import assert from "node:assert/strict";
import test from "node:test";
import {
  activeForgeSustain,
  beginForgeSustain,
  endForgeSustain,
  maintainForgeSustain,
  nextForgeTurn,
  sustainLimit,
} from "../src/rules/forge-sustain.mjs";

const fog = { id: "spell:air:3", duration: "Sustained, up to 1 minute" };
const bead = { id: "spell:flame:a2", duration: "Sustained, up to 3 rounds" };

test("repeating Sustain Spell records upkeep once and never extends the printed duration", () => {
  let hero = beginForgeSustain({ sp: 0 }, fog);
  assert.equal(maintainForgeSustain(hero, fog), hero);
  hero = nextForgeTurn(hero, fog);
  assert.ok(activeForgeSustain(hero, fog));
  hero = maintainForgeSustain(hero, fog);
  assert.equal(hero.sp, 0);
  assert.equal(Object.hasOwn(hero, "mainSpent"), false);
  assert.equal(Object.hasOwn(hero, "maneuverSpent"), false);
  assert.equal(maintainForgeSustain(hero, fog), hero);
  hero = nextForgeTurn(hero, fog);
  assert.ok(activeForgeSustain(hero, fog));
  hero = nextForgeTurn(hero, fog);
  assert.equal(hero.sustain, undefined);
});

test("a new sustained spell replaces the prior one and ends at its printed limit or on unconsciousness", () => {
  assert.equal(sustainLimit(fog), 10);
  assert.equal(sustainLimit(bead), 3);
  let hero = beginForgeSustain(beginForgeSustain({ sp: 4, workshopTurn: 8 }, fog), bead);
  assert.equal(activeForgeSustain(hero, fog), null);
  assert.ok(activeForgeSustain(hero, bead));
  assert.equal(activeForgeSustain(hero, bead, true), null);
  assert.equal(endForgeSustain(hero).sustain, undefined);
  assert.equal(nextForgeTurn(hero, bead, true).sustain, undefined);
  for (let turn = 9; turn <= 10; turn++) {
    hero = nextForgeTurn(hero, bead);
    hero = maintainForgeSustain(hero, bead);
    assert.equal(hero.workshopTurn, turn);
  }
  hero = nextForgeTurn(hero, bead);
  assert.equal(hero.sustain, undefined);
  assert.equal(hero.sp, 4);
});
