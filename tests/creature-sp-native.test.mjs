import test from "node:test";
import assert from "node:assert/strict";
import {
  declareCreatureAction, declareNpcMelee, editCreatureSp, registerCreatureSp, settlePaidCreatureAction,
} from "../src/services/npc-attacks.mjs";

import { enqueueCharacterOperation } from "../src/services/authority.mjs";
import { profileFingerprint } from "../src/rules/profile-update.mjs";

const ID = "heroes-of-legend";
const action = {
  id: "cast", name: "Cast", category: "main", attributeKey: "reason",
  defenseSource: "Reason", referenceMarkdown: "", spCost: 3,
};

function fixture(value = 3) {
  const actions = [{ ...action }, { ...action, id: "legacy", spCost: undefined }];
  const actorFlags = {};
  const messages = new Map();
  const user = { id: "GM", isGM: true, targets: new Set() };
  const actor = {
    type: "creature", id: "caster", uuid: "Actor.caster", name: "Caster",
    system: {
      actions: { entries: actions }, sp: { value, max: value }, health: { value: 12 },
      threat: { boons: 0, banes: 0 }, basicMelee: { weak: 5, standard: 3, strong: 2 },
    },
    effects: [],
    testUserPermission: () => true,
    getFlag: (_scope, key) => actorFlags[key],
    async update(changes) {
      this.system.sp.value = changes["system.sp.value"];
      this.system.sp.max = changes["system.sp.max"] ?? this.system.sp.max;
      for (const [key, entry] of Object.entries(changes)) {
        const match = key.match(/creatureSpReceipts\.(.+)$/);
        if (match) (actorFlags.creatureSpReceipts ??= {})[match[1]] = entry;
      }
    },
  };
  globalThis.game = {
    user, users: { activeGM: user }, socket: { id: "relay" },
    settings: { get: () => ({ userId: user.id, clientId: "relay" }) },
    combats: { contents: [] }, messages,
  };
  globalThis.fromUuid = async uuid => uuid === actor.uuid ? actor : null;
  globalThis.foundry = {
    applications: { handlebars: { renderTemplate: async (_path, context) => context } },
  };
  globalThis.ChatMessage = {
    getSpeaker: ({ actor }) => ({ actor: actor.id }),
    async create(data) {
      const flags = data.flags[ID];
      const message = {
        id: String(messages.size + 1), content: data.content, author: { ...game.user },
        getFlag: (_scope, key) => flags[key],
        async update(changes) {
          if (this.failNextUpdate) {
            this.failNextUpdate = false;
            throw new Error("Chat update interrupted");
          }
          this.content = changes.content;
          for (const [key, entry] of Object.entries(changes))
            if (key.startsWith(`flags.${ID}.`)) flags[key.split(".").at(-1)] = entry;
          return this;
        },
      };
      messages.set(message.id, message);
      return message;
    },
  };
  return { actor, actors: actorFlags, messages };
}

test("paid declaration waits for the interruption window and preserves unpaid fallback", async () => {
  const { actor } = fixture();
  const pending = await declareCreatureAction(actor, "cast");
  assert.equal(pending.content.awaitingPayment, true);
  assert.equal(pending.getFlag(ID, "attackCard"), undefined);
  assert.equal(actor.system.sp.value, 3);
  await settlePaidCreatureAction(pending.id, true);
  await settlePaidCreatureAction(pending.id);
  assert.equal(pending.content.interrupted, true);
  assert.equal(actor.system.sp.value, 3);

  const paid = await declareCreatureAction(actor, "cast");
  await settlePaidCreatureAction(paid.id);
  assert.equal(actor.system.sp.value, 0);
  assert.equal(paid.getFlag(ID, "attackCard").spCost, 3);
  await assert.rejects(declareCreatureAction(actor, "cast"), /requires 3 SP/);
  const legacy = await declareCreatureAction(actor, "legacy");
  assert.ok(legacy.getFlag(ID, "attackCard"));
  const basic = await declareNpcMelee(actor);
  assert.equal(basic.getFlag(ID, "attackCard").title, "Basic Melee");
  assert.equal(actor.system.sp.value, 0);
});

test("concurrent declarations and chat reconciliation cannot charge twice or overdraw", async () => {
  const { actor } = fixture();
  const first = await declareCreatureAction(actor, "cast");
  const second = await declareCreatureAction(actor, "cast");
  first.failNextUpdate = true;

  const [failed, insufficient, retry] = await Promise.allSettled([
    settlePaidCreatureAction(first.id),
    settlePaidCreatureAction(second.id),
    settlePaidCreatureAction(first.id),
  ]);
  assert.match(failed.reason.message, /Chat update interrupted/);
  assert.match(insufficient.reason.message, /has 0 SP/);
  assert.equal(retry.status, "fulfilled");
  assert.ok(first.getFlag(ID, "attackCard"));
  assert.equal(second.getFlag(ID, "attackCard"), undefined);
  assert.equal(actor.system.sp.value, 0);
});

test("the table decides whether a creature continues while defeated or paralyzed", async () => {
  const { actor } = fixture();
  const pending = await declareCreatureAction(actor, "cast");
  actor.system.health.value = 0;
  actor.effects.push({
    active: true, id: "paralyzed",
    getFlag: (_scope, key) => key === "condition"
      ? { key: "paralyzed", source: "Opportunity", rating: 1, persistence: "temporary" }
      : undefined,
  });
  await settlePaidCreatureAction(pending.id);
  assert.equal(actor.system.sp.value, 0);
  assert.ok(pending.getFlag(ID, "attackCard"));
});

test("an interrupted or changed creature declaration does not spend SP", async () => {
  const { actor } = fixture();
  const pending = await declareCreatureAction(actor, "cast");
  actor.system.actions.entries[0].spCost = 4;
  await assert.rejects(settlePaidCreatureAction(pending.id), /action changed/);
  await settlePaidCreatureAction(pending.id, true);
  assert.equal(pending.content.interrupted, true);
  assert.equal(actor.system.sp.value, 3);
});

test("manual correction respects range, GM and concurrent payment", async () => {
  const { actor, actors } = fixture();
  const pending = await declareCreatureAction(actor, "cast");
  const before = { ...actor.system.sp };
  await settlePaidCreatureAction(pending.id);
  await assert.rejects(editCreatureSp(actor, before, {value: 5, max: 6}), /reserve changed/);
  await assert.rejects(editCreatureSp(actor, actor.system.sp, {value: 5, max: 4}), /within the maximum/);
  await editCreatureSp(actor, { ...actor.system.sp }, {value: 5, max: 6});
  assert.deepEqual(actor.system.sp, {value: 5, max: 6});
  game.user.isGM = false;
  await assert.rejects(editCreatureSp(actor, actor.system.sp, {value: 1, max: 6}), /DA manages/);
  game.user.isGM = true;
  actors.summon = { record: { id: "summon" } };
  await assert.rejects(declareCreatureAction(actor, "cast"), /summon attack workflow/);
  await assert.rejects(declareNpcMelee(actor), /summon attack workflow/);
  await assert.rejects(editCreatureSp(actor, actor.system.sp, {value: 1, max: 6}), /summon workflow/);
});


test("a second GM forwards settlement to the designated socket", async () => {
  const { actor } = fixture();
  const pending = await declareCreatureAction(actor, "cast");
  const activeGm = game.user;
  const secondGm = { ...activeGm, id: "otherGM" };
  game.user = secondGm;
  game.socket.id = "otherSocket";
  const request = await settlePaidCreatureAction(pending.id);
  assert.equal(actor.system.sp.value, 3);
  assert.equal(request.getFlag(ID, "actionExecution").executorClientId, "relay");

  const creationHooks = [];
  globalThis.Hooks = { on: (name, callback) => {
    if (name === "createChatMessage") creationHooks.push(callback);
  }};
  registerCreatureSp();
  for (const callback of creationHooks) callback(request);
  await enqueueCharacterOperation(() => {});
  assert.equal(actor.system.sp.value, 3);

  game.user = activeGm;
  game.socket.id = "relay";
  for (const callback of creationHooks) callback(request);
  await enqueueCharacterOperation(() => {});
  assert.equal(actor.system.sp.value, 0);
  assert.ok(pending.getFlag(ID, "attackCard"));
});

test("an implicit zero SP cost preserves legacy profile fingerprints", () => {
  assert.equal(profileFingerprint({ entries: [{ id: "action" }] }),
    profileFingerprint({ entries: [{ id: "action", spCost: 0 }] }));
  assert.notEqual(profileFingerprint({ entries: [{ id: "action" }] }),
    profileFingerprint({ entries: [{ id: "action", spCost: 1 }] }));
});
