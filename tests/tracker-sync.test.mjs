import assert from "node:assert/strict";
import test from "node:test";
import { eligibleEncounterIds, startEncounter, chooseParticipant } from "../src/rules/encounter.mjs";
import { combatantVisible, liveEncounterState } from "../src/services/combat.mjs";

class CoreCombat {
  setupTurns() {
    this.turns = this.combatants.contents.sort(this._sortCombatants);
    this.activeId = this.turns[this.turn]?.id ?? null;
    return this.turns;
  }

  _sortCombatants(a, b) {
    return b.initiative - a.initiative || (a.id > b.id ? 1 : -1);
  }
}

class Combatants extends Map {
  get contents() { return [...this.values()]; }
  filter(predicate) { return this.contents.filter(predicate); }
  reduce(reducer, initial) { return this.contents.reduce(reducer, initial); }
}

function combatant(id, { initiative = 0, side = "players", summon = false } = {}) {
  return {
    id, initiative, actor: { getFlag: () => summon ? { record: {} } : null },
    getFlag: (_, key) => key === "side" ? side : null,
  };
}

test("set up native rows preserves HOL selection by Combatant ID and clears a deleted current turn", async () => {
  globalThis.foundry = {
    documents: { Combat: CoreCombat },
    applications: { api: { ApplicationV2: class {}, HandlebarsApplicationMixin: base => base } },
  };
  const { HOLCombat } = await import("../src/documents/combat.mjs");
  const ally = combatant("ally");
  const reserve = combatant("reserve");
  const enemy = combatant("enemy", { side: "opposition", initiative: 5 });
  const summon = combatant("summon", { summon: true });
  const combat = new HOLCombat();
  combat.combatants = new Combatants([ally, reserve, enemy, summon].map(entry => [entry.id, entry]));
  const state = startEncounter([{ id: ally.id, side: "players" }, { id: enemy.id, side: "opposition" }], [6, 6, 6]);
  const saved = chooseParticipant(state, ally.id);
  combat.getFlag = () => saved;
  Object.assign(combat, { turn: 0, round: 1 });

  assert.equal(combat.setupTurns()[combat.turn].id, ally.id);
  reserve.initiative = 20;
  assert.equal(combat.setupTurns()[combat.turn].id, ally.id);
  assert.equal(combat.turn, 2);
  combat.combatants.delete(ally.id);
  combat.setupTurns();
  assert.equal(combat.turn, null);
  assert.equal(combat.activeId, null);
  assert.equal(combat.round, 1);
  assert.deepEqual([...eligibleEncounterIds(liveEncounterState(combat))], [reserve.id]);
  assert.equal(saved.current, ally.id);
  assert.equal(saved.revision, 2);
});

test("tracker uses native visibility and checks equivalent Combatant ownership for remote users", () => {
  const player = { isGM: false };
  const owner = { isGM: false };
  const da = { isGM: true };
  globalThis.game = { user: player };
  const combatant = {
    hidden: true, visible: false, token: { hidden: true },
    testUserPermission: (user, level) => level === "OWNER" && (user === owner || user === da),
  };
  assert.equal(combatantVisible(combatant, player), false);
  assert.equal(combatantVisible(combatant, owner), true);
  assert.equal(combatantVisible(combatant, da), true);
  combatant.visible = true;
  assert.equal(combatantVisible(combatant, player), true);
  combatant.hidden = false;
  assert.equal(combatantVisible(combatant, {}), true);
});
