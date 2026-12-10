import assert from "node:assert/strict";
import test from "node:test";
import { addCreatureSpell, creatureSpellReference, isCreatureSpell, removeCreatureSpell } from "../src/services/creature-spells.mjs";
import { declareCreatureSpell, settlePaidCreatureAction } from "../src/services/npc-attacks.mjs";
import { printedCreatureSpellIcon } from "../src/rules/creature-actions.mjs";

const ID = "heroes-of-legend";

function spellItem(sp, { readable = true, description = "", flags = { spell: { sp, action: "Main Action" } } } = {}) {
  const data = {
    type: "ability", _id: "catalog-spell", folder: "spells", ownership: { default: 2 },
    name: "Burning Hands", img: "worlds/test/custom-spell.webp",
    system: { description }, flags: { [ID]: flags },
  };
  return {
    ...data, id: data._id, uuid: "Item." + (flags.spell?.sp ?? "legacy"),
    getFlag: (_, key) => flags[key],
    testUserPermission: (_, level) => readable && level === "OBSERVER",
    toObject: () => structuredClone(data),
  };
}

function fixture(npc) {
  const da = { id: "da", isGM: true };
  const flags = { npc };
  const messages = new Map();
  const items = new Map();
  let paidWrites = 0;
  const actor = {
    type: "creature", id: "creature", uuid: "Actor.creature", name: "Caster",
    img: "worlds/test/custom-portrait.webp", items, effects: [],
    system: { sp: { value: 4, max: 5 }, health: { value: 10 }, actions: { entries: [{ id: "printed" }] } },
    getFlag: (_, key) => flags[key],
    testUserPermission: (user, level) => level === "OWNER" && user.owner !== false,
    async createEmbeddedDocuments(type, [data]) {
      assert.equal(type, "Item");
      assert(!("_id" in data || "folder" in data || "ownership" in data));
      const copy = {
        ...data, id: "embedded-spell", actor,
        getFlag: (_, key) => data.flags[ID][key],
        testUserPermission: (_, level) => level === "OBSERVER",
      };
      this.items.set(copy.id, copy);
      return [copy];
    },
    async deleteEmbeddedDocuments(type, ids) {
      assert.equal(type, "Item");
      for (const id of ids) this.items.delete(id);
    },
    async update(data) {
      paidWrites++;
      this.system.sp.value = data["system.sp.value"];
      for (const [key, entry] of Object.entries(data)) {
        const receipt = key.match(/creatureSpReceipts\.(.+)$/)?.[1];
        if (receipt) (flags.creatureSpReceipts ??= {})[receipt] = entry;
      }
    },
  };
  globalThis.game = {
    user: da, users: { activeGM: da }, socket: { id: "client" }, messages,
    settings: { get: () => ({ userId: da.id, clientId: "client" }) },
  };
  globalThis.fromUuid = async uuid => uuid === actor.uuid ? actor : undefined;
  globalThis.foundry = { applications: { handlebars: { renderTemplate: async (_, context) => context } } };
  globalThis.ChatMessage = {
    getSpeaker: ({ actor }) => ({ actor: actor.id }),
    async create(data) {
      const messageFlags = data.flags[ID];
      const message = {
        id: String(messages.size + 1), author: da, content: data.content,
        getFlag: (_, key) => messageFlags[key],
        async update(data) {
          this.content = data.content;
          for (const [key, value] of Object.entries(data))
            if (key.startsWith(`flags.${ID}.`)) messageFlags[key.split(".").at(-1)] = value;
          return this;
        },
      };
      messages.set(message.id, message);
      return message;
    },
  };
  return { actor, messages, writes: () => paidWrites };
}

test("dropping and removing spells use embedded Items for creatures and both NPC modes", async () => {
  for (const npc of [undefined, { enabled: true, profileLinked: true }, { enabled: true, profileLinked: false }]) {
    const { actor } = fixture(npc);
    const source = spellItem(1, { description: "<p>Deal fire damage.</p>" });
    const copy = await addCreatureSpell(actor, source);
    const saved = actor.items.get(copy.id);
    assert.equal(saved.img, source.img);
    assert.equal(saved.system.description, source.system.description);
    assert.deepEqual(creatureSpellReference(saved).costOptions, [1]);
    assert.equal(await addCreatureSpell(actor, copy), copy);
    assert.equal(await addCreatureSpell(actor, source), copy);
    assert.equal(actor.items.size, 1);
    await removeCreatureSpell(actor, saved.id);
    assert.equal(actor.items.size, 0);
    assert.equal(actor.img, "worlds/test/custom-portrait.webp");
    assert.deepEqual(actor.system.sp, { value: 4, max: 5 });
    assert.deepEqual(actor.system.actions.entries, [{ id: "printed" }]);
    assert.equal(source.id, "catalog-spell");
  }
});

test("drops require native write and source visibility permissions", async () => {
  const { actor } = fixture();
  await assert.rejects(addCreatureSpell(actor, spellItem(1, { readable: false })), /readable Item/);
  await assert.rejects(addCreatureSpell(actor, spellItem(1, { flags: {} })), /readable Item/);
  game.user.owner = false;
  await assert.rejects(addCreatureSpell(actor, spellItem(1)), /editable creature/);
  await assert.rejects(removeCreatureSpell(actor, "hidden-item"), /editable creature/);
  assert.equal(actor.items.size, 0);
});

test("explicit legacy formats retain spell timing and costs", () => {
  const item = spellItem(null, { flags: {},
    description: "<dl><dt>Magic</dt><dd>Spell</dd><dt>Action</dt><dd>Reaction</dd><dt>SP</dt><dd>1/2/4 SP</dd></dl>",
  });
  const reference = creatureSpellReference(item);
  assert.equal(reference.timing, "Reaction");
  assert.deepEqual(reference.costOptions, [1, 2, 4]);
  assert.equal(reference.costLabel, "1/2/4 SP");
  assert.equal(isCreatureSpell(spellItem(null, { flags: { spell: { magic: "Pact reprieve (not a spell)" } } })), false);
  assert.deepEqual(creatureSpellReference(spellItem("Variable")).costOptions, []);
});

test("DA payment uses the chosen cost exactly once and refuses changed or unaffordable spells", async () => {
  const { actor, writes } = fixture({ enabled: true, profileLinked: false });
  const spell = await addCreatureSpell(actor, spellItem([1, 3]));
  await assert.rejects(declareCreatureSpell(actor, spell.id), /listed SP cost/);
  await assert.rejects(declareCreatureSpell(actor, spell.id, 2), /listed SP cost/);
  const pending = await declareCreatureSpell(actor, spell.id, 3);
  assert.equal(pending.getFlag(ID, "paidCreatureAction").reference.spellItemId, spell.id);
  assert.equal(actor.system.sp.value, 4);
  assert.equal(pending.content.awaitingPayment, true);
  await settlePaidCreatureAction(pending.id);
  await settlePaidCreatureAction(pending.id);
  assert.equal(actor.system.sp.value, 1);
  assert.equal(writes(), 1);
  assert.equal(pending.getFlag(ID, "creatureAction").spCost, 3);
  await assert.rejects(declareCreatureSpell(actor, spell.id, 3), /requires 3 SP/);
  const changed = await declareCreatureSpell(actor, spell.id, 1);
  await removeCreatureSpell(actor, spell.id);
  await assert.rejects(settlePaidCreatureAction(changed.id), /changed/);
  await settlePaidCreatureAction(changed.id, true);
  assert.equal(changed.getFlag(ID, "creatureActionInterrupted"), true);
  assert.equal(actor.system.sp.value, 1);
  assert.equal(writes(), 1);
});

test("spells with a zero or manual cost post rules without changing the reserve", async () => {
  const { actor, writes } = fixture();
  const free = await addCreatureSpell(actor, spellItem(0));
  const message = await declareCreatureSpell(actor, free.id);
  assert.equal(message.getFlag(ID, "creatureAction").spCost, 0);
  const variable = await addCreatureSpell(actor, spellItem("Variable"));
  const reference = await declareCreatureSpell(actor, variable.id);
  assert.equal(reference.getFlag(ID, "creatureAction").spCost, null);
  assert.match(reference.content.costLabel, /printed spell costs/);
  game.user.isGM = false;
  await assert.rejects(declareCreatureSpell(actor, variable.id), /DA declares/);
  assert.equal(actor.system.sp.value, 4);
  assert.equal(writes(), 0);
});

test("printed specialties use distinct authored artwork, including tagged zero-SP spells", () => {
  const triage = printedCreatureSpellIcon({ name: "Keeper’s warmth (Triage)", spCost: 2 });
  const finder = printedCreatureSpellIcon({ name: "The Finder’s eye", spCost: 2 });
  assert.match(triage, /restoration-heal\.svg$/);
  assert.match(finder, /farseeing-path\.svg$/);
  assert.match(printedCreatureSpellIcon({ name: "Custom Ritual", spCost: 0, referenceMarkdown: "**Spell:** Cast in daylight." }), /spell\.svg$/);
  assert.equal(printedCreatureSpellIcon({ name: "Basic Melee", spCost: 0 }), null);
});
