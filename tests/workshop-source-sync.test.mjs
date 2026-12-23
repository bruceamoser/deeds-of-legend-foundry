import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url)));
const lock = read("content/forge-source-lock.json");
const graph = read("static/data/forge.json");

test("Workshop generated catalogs share the immutable Forge source pin", () => {
  for (const name of ["forge", "forge-journals", "forge-references", "forge-party", "forge-creatures"])
    assert.equal(read(`static/data/${name}.json`).sourceCommit, lock.commit, name);
  const journals = read("static/data/forge-journals.json").records;
  assert.equal(journals.find(record => record.id === "rule-objectives").source.path, "design/rules/objectives.md");
  for (const record of journals)
    assert.equal(createHash("sha256").update(record.markdown).digest("hex"), record.source.sha256, record.source.path);
});

test("Workshop preserves current spell actions and complete effects", () => {
  const spell = id => graph.spells.find(record => record.id === id);
  assert.equal(spell("spell:growth:3").name, "Wayfarer’s Berries");
  assert.match(spell("spell:growth:3").effect, /1 HP/);
  assert.equal(spell("spell:growth:6").action, "Main Action");
  assert.match(spell("spell:growth:6").effect, /difficult terrain/);
  assert.equal(spell("spell:transformation:a2").action, "Main Action");
  assert.match(spell("spell:transformation:a2").effect, /Main Action to bite or claw one adjacent creature/);
});
