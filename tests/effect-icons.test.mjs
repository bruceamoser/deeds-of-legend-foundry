import test from "node:test";
import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import { CONDITION_KINDS } from "../src/rules/conditions.mjs";
import { conditionIcon } from "../src/rules/condition-icons.mjs";

test("all authored statuses have distinct, packaged icons", async () => {
  const keys = [...Object.keys(CONDITION_KINDS), "dead", "burrow", "hover", "fly"];
  const icons = keys.map(conditionIcon);
  assert.equal(new Set(icons).size, keys.length);
  for (const img of icons) {
    assert.match(img, /^systems\/heroes-of-legend\/assets\/icons\/conditions\/[a-z]+\.svg$/);
    await access(new URL(`../static/${img.slice("systems/heroes-of-legend/".length)}`, import.meta.url));
  }
});
