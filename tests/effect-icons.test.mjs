import test from "node:test";
import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import { CONDITION_KINDS } from "../src/rules/conditions.mjs";
import { conditionIcon } from "../src/rules/condition-icons.mjs";
import { refreshDefaultEffectIcons } from "../src/services/effect-icons.mjs";

test("all authored statuses have distinct, packaged icons", async () => {
  const keys = [...Object.keys(CONDITION_KINDS), "dead", "burrow", "hover", "fly"];
  const icons = keys.map(conditionIcon);
  assert.equal(new Set(icons).size, keys.length);
  for (const img of icons) {
    assert.match(img, /^systems\/heroes-of-legend\/assets\/icons\/conditions\/[a-z]+\.svg$/);
    await access(new URL(`../static/${img.slice("systems/heroes-of-legend/".length)}`, import.meta.url));
  }
});

test("effect icon refresh changes only exact defaults on owned world Actors and is idempotent", async () => {
  globalThis.game = { user: { id: "test" } };
  const writes = [];
  const effect = (id, img, { condition, hpDeath, status } = {}) => ({
    id, img,
    statuses: new Set(status ? [status] : []),
    toObject() {
      return { img: this.img, flags: { "heroes-of-legend": { condition: condition && { key: condition }, hpDeath } } };
    },
  });
  const effects = [
    effect("burning", "icons/svg/fire.svg", { condition: "burning" }),
    effect("imported", "icons/svg/aura.svg", { condition: "blinded" }),
    effect("chosen", "worlds/custom.webp", { condition: "freezing" }),
    effect("custom-death", "icons/svg/fire.svg", { hpDeath: true }),
    effect("flight", "icons/svg/wing.svg", { status: "fly" }),
    effect("unmanaged", "icons/svg/aura.svg"),
  ];
  const actor = {
    effects,
    pack: "",
    testUserPermission: () => true,
    async updateEmbeddedDocuments(type, updates) {
      writes.push([type, updates]);
      for (const { _id, img } of updates) effects.find(effect => effect.id === _id).img = img;
    },
  };
  try {
    await refreshDefaultEffectIcons({ ...actor, testUserPermission: () => false });
    await refreshDefaultEffectIcons({ ...actor, pack: "heroes-of-legend.creatures" });
    assert.deepEqual(writes, []);
    await refreshDefaultEffectIcons(actor);
    await refreshDefaultEffectIcons(actor);
    assert.deepEqual(writes, [["ActiveEffect", [
      { _id: "burning", img: conditionIcon("burning") },
      { _id: "imported", img: conditionIcon("blinded") },
      { _id: "flight", img: conditionIcon("fly") },
    ]]]);
  } finally {
    delete globalThis.game;
  }
});
