import test from "node:test";
import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { actorArtworkUpdate, catalogItemIcon, itemIconForData, itemDisplayIcon, hasGenericItemIcon, DEFAULT_ABILITY_ICON, DEFAULT_EQUIPMENT_ICON } from "../src/rules/item-icons.mjs";
import { abilityItemSource, equipmentItemSource, authoredItemDocument } from "../src/rules/item-construction.mjs";
import { spellIcon } from "../src/rules/spell-icons.mjs";

const choices = JSON.parse(await readFile(new URL("../static/data/choices.json", import.meta.url)));
const inventory = JSON.parse(await readFile(new URL("../static/data/inventory.json", import.meta.url)));
const forge = JSON.parse(await readFile(new URL("../static/data/forge.json", import.meta.url)));
const catalogs = { choices: choices.records, inventory, forge };

test("every approved ability and equipment grant and authored pack has packaged Deeds art", async () => {
  const images = new Set();
  for (const record of choices.records.filter(r => r.kind === "ability")) {
    const item = abilityItemSource(record, { sourceCommit: choices.sourceCommit });
    assert.equal(item.img, catalogItemIcon(record));
    assert.notEqual(item.img, DEFAULT_ABILITY_ICON, `Approved ability needs a specific mark: ${record.id}`);
    assert.equal(authoredItemDocument(item, "1234567890abcdef").img, item.img);
    images.add(item.img);
  }
  for (const record of inventory.equipment) {
    const item = equipmentItemSource(record, { sourceCommit: choices.sourceCommit });
    assert.equal(item.img, catalogItemIcon(record));
    assert.equal(authoredItemDocument(item, "1234567890abcdef").img, item.img);
    images.add(item.img);
  }
  assert.ok(images.size > 30);
  for (const image of images) {
    assert.match(image, /^systems\/heroes-of-legend\/assets\/(marks|icons)\/[a-z]+\.(webp|svg)$/);
    await access(new URL(`../static/${image.replace("systems/heroes-of-legend/", "")}`, import.meta.url));
  }
});

test("discipline marks, signature families and recognizable equipment and actions map predictably", () => {
  const life = choices.records.find(r => r.id === "ability-a-bough-for-the-fallen");
  assert.match(catalogItemIcon(life), /marks\/life\.webp$/);
  assert.match(catalogItemIcon({ id: "ability-signature-blade-cut-and-turn", kind: "ability" }), /marks\/arms\.webp$/);
  for (const [id, subject] of [
    ["item-ordinary-melee-weapon", "sword"], ["item-lesser-healing-bottle", "potion"],
    ["item-ordinary-shield", "shield"], ["item-local-map", "map"],
    ["ability-basic-ranged", "bow"], ["ability-a-name-worth-knowing", "book"],
    ["item-folding-launcher", "bow"], ["item-spring-hook-bracer", "tools"],
  ]) assert.match(catalogItemIcon({ id, kind: id.startsWith("ability-") ? "ability" : "equipment" }), new RegExp(`/icons/${subject}\\.svg$`));
  assert.equal(catalogItemIcon({ id: "ability-unknown", kind: "ability" }), DEFAULT_ABILITY_ICON);
  assert.equal(catalogItemIcon({ id: "../../unsafe" }), DEFAULT_EQUIPMENT_ICON);
});

test("default recognition preserves chosen local, host and remote art", () => {
  for (const image of [undefined, null, "", "icons/svg/item-bag.svg", "icons/svg/item.svg"])
    assert.equal(hasGenericItemIcon(image), true);
  for (const image of ["worlds/my-world/item-bag.svg", "icons/custom-bag.webp", "https://example.com/item.png"]) {
    assert.equal(hasGenericItemIcon(image), false);
    assert.equal(itemIconForData({ type: "equipment", img: image, system: { catalogId: "item-water-flask" } }, catalogs), null);
  }
});

test("native item creation fetches the artwork catalog only when needed", async t => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async url => {
    const filename = url.split("/").pop();
    requests.push(filename);
    return { ok: true, json: async () => JSON.parse(await readFile(new URL(`../static/data/${filename}`, import.meta.url))) };
  });
  class NativeItem {
    constructor(data) { Object.assign(this, data); }
    toObject() { return { ...this }; }
    updateSource(changes) { Object.assign(this, changes); }
    async _preCreate() { return true; }
  }
  globalThis.foundry = { documents: { Item: NativeItem } };
  t.after(() => delete globalThis.foundry);
  const { HOLItem } = await import("../src/documents/item.mjs");
  const create = async data => {
    const item = new HOLItem(data);
    await item._preCreate(data, {}, {});
    return item;
  };

  const ordinary = await create({ type: "equipment", img: "icons/svg/item-bag.svg" });
  assert.equal(ordinary.img, DEFAULT_EQUIPMENT_ICON);
  assert.deepEqual(requests, []);

  const spell = forge.spells.find(record => record.name === "Fire Bolt");
  const catalogSpell = { type: "ability", img: DEFAULT_ABILITY_ICON, flags: { "heroes-of-legend": { catalogId: spell.id } } };
  const spellItem = await create(catalogSpell);
  assert.equal(spellItem.img, spellIcon(spell));
  assert.equal(requests.length, 5);

  const custom = await create({ ...catalogSpell, img: "worlds/custom.webp" });
  assert.equal(custom.img, "worlds/custom.webp");
  assert.equal(requests.length, 5);
});

test("native cards and explicit creation recognize the exact old Item default", () => {
  const flask = { type: "equipment", system: { catalogId: "item-water-flask" }, img: "icons/sundries/survival/waterskin-leather-brown.webp" };
  assert.equal(itemDisplayIcon(flask, catalogs), catalogItemIcon({ id: "item-water-flask" }));
  flask.img = "icons/consumables/potions/potion-flask-corked-green.webp";
  assert.equal(itemDisplayIcon(flask, catalogs), flask.img);
  flask.img = "systems/heroes-of-legend/assets/icons/potion.svg";
  assert.equal(itemDisplayIcon(flask, catalogs), flask.img);
  const ability = { type: "ability", flags: { "heroes-of-legend": { catalogId: "ability-basic-ranged" } }, img: "icons/weapons/bows/shortbow-leather.webp" };
  assert.match(itemIconForData(ability, catalogs), /icons\/bow\.svg$/);
});

test("legacy spells use spell-specific art and preserve chosen art", () => {
  const spell = forge.spells.find(record => record.name === "Fire Bolt");
  const item = { type: "ability", flags: { "heroes-of-legend": { catalogId: spell.id, spell } }, img: "icons/svg/item-bag.svg" };
  assert.equal(itemDisplayIcon(item, catalogs), spellIcon(spell));
  item.img = DEFAULT_ABILITY_ICON;
  assert.equal(itemDisplayIcon(item, catalogs), spellIcon(spell));
  item.img = "worlds/custom-spell.svg";
  assert.equal(itemDisplayIcon(item, catalogs), item.img);
});

test("actor default artwork preserves custom portraits and token textures", () => {
  const stock = "icons/svg/mystery-man.svg";
  const npc = "systems/heroes-of-legend/assets/icons/creature.svg";
  const character = "systems/heroes-of-legend/assets/icons/character.svg";
  assert.deepEqual(actorArtworkUpdate({ type: "creature", img: stock }), { img: npc, "prototypeToken.texture.src": npc });
  assert.deepEqual(actorArtworkUpdate({ type: "character", img: stock, prototypeToken: { texture: { src: "worlds/custom-token.webp" } } }), { img: character });
  assert.equal(actorArtworkUpdate({ type: "character", img: "worlds/custom-portrait.webp" }), null);
});


test("known crest and signature defaults move to their current specific artwork", () => {
  const signature = { kind: "ability", id: "ability-signature-protector-healing-hands" };
  const combat = { kind: "ability", id: "arms:bladework:1", disciplineId: "arms" };
  const skill = { kind: "ability", id: "medicine:diagnosis:1", disciplineId: "medicine" };
  const local = { choices: [signature, combat, skill] };
  const item = (id, img, spell = false) => ({
    type: "ability", img,
    flags: { "heroes-of-legend": { catalogId: id, ...(spell ? { workshopRecord: { kind: "spell" } } : {}) } },
  });
  const mark = name => `systems/heroes-of-legend/assets/marks/${name}.webp`;
  assert.equal(itemIconForData(item(signature.id, mark("guard"), true), local), spellIcon(signature));
  assert.equal(itemIconForData(item(signature.id, mark("mind"), true), local), null);
  assert.equal(itemIconForData(item(combat.id, DEFAULT_ABILITY_ICON), local), mark("arms"));
  assert.equal(itemIconForData(item(skill.id, DEFAULT_ABILITY_ICON), local), mark("medicine"));
  assert.equal(itemIconForData(item("custom-card", DEFAULT_ABILITY_ICON), local), null);
});
