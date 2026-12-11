import { attackTokenSnapshot } from "./defender-selection.mjs";
import { spellActionLabel } from "../rules/forge-casting.mjs";
import { formatStoredRuleProse } from "../rules/authored-markdown.mjs";
import { isSummon } from "../rules/summon-profile.mjs";

const ID = "heroes-of-legend";

function legacySpellDetail(description, field) {
  const html = description.match(new RegExp(String.raw`<dt>\s*${field}\s*</dt>\s*<dd>([^<]+)</dd>`, "i"));
  const markdown = description.match(new RegExp(String.raw`\*\*${field}:\*\*\s*([^<>\n*]+)`, "i"));
  return (html?.[1] ?? markdown?.[1])?.trim();
}

export function isCreatureSpell(item) {
  if (item?.type !== "ability") return false;
  const spell = item.getFlag(ID, "spell");
  const description = item.system.description ?? "";
  const magic = spell?.magic ?? legacySpellDetail(description, "Magic") ?? "";
  if (/\bnot a spell\b/i.test(magic)) return false;
  return Boolean(spell || item.getFlag(ID, "workshopRecord")?.kind === "spell" ||
    /^spell(?:-mastery)?:/.test(item.getFlag(ID, "catalogId") ?? "") ||
    /^(?:ritual )?spell\b/i.test(magic));
}

function listedSpellCosts(cost) {
  if (typeof cost === "string" && /^\d+(?:\s*\/\s*\d+)*(?:\s*SP)?$/i.test(cost.trim()))
    cost = cost.trim().replace(/\s*SP$/i, "").split("/").map(Number);
  const options = Array.isArray(cost) ? cost : [cost];
  if (!options.every(value => Number.isSafeInteger(value) && value >= 0)) return [];
  return [...new Set(options)];
}

export function creatureSpellReference(item) {
  if (!isCreatureSpell(item)) return null;
  const spell = item.getFlag(ID, "spell");
  const record = item.getFlag(ID, "workshopRecord");
  const description = item.system.description ?? "";
  const costOptions = listedSpellCosts(spell?.sp ?? record?.sp ?? legacySpellDetail(description, "SP"));
  return {
    spellItemId: item.id,
    title: item.name,
    timing: (spell && spellActionLabel(spell)) || record?.action ||
      legacySpellDetail(description, "Action") || "See spell rules",
    costOptions,
    costLabel: costOptions.length ? `${costOptions.join("/")} SP` : "See spell rules",
    description: formatStoredRuleProse(description),
    sourceCommit: item.getFlag(ID, "sourceCommit") ?? null,
  };
}

export function assertEditableCreature(actor) {
  if (actor?.type !== "creature" || !actor.id || actor.pack ||
      !actor.testUserPermission(game.user, "OWNER"))
    throw new Error("Choose a saved, editable creature or NPC.");
}

export async function addCreatureSpell(actor, item) {
  assertEditableCreature(actor);
  if (isSummon(actor)) throw new Error("Return to the creature sheet to add spells.");
  if (!isCreatureSpell(item) || !item.testUserPermission(game.user, "OBSERVER"))
    throw new Error("Drop a readable Item from the Spells folder in Deeds of Legend Abilities, or a spell from the Items directory.");
  if (item.actor?.uuid === actor.uuid) return item;
  const source = item.uuid;
  const prior = source && [...actor.items.values()].find(owned => owned.getFlag(ID, "creatureSpellSource") === source);
  if (prior) return prior;
  const data = item.toObject();
  data.flags ??= {};
  (data.flags[ID] ??= {}).creatureSpellSource = source;
  delete data._id;
  delete data.folder;
  delete data.ownership;
  const created = await actor.createEmbeddedDocuments("Item", [data]);
  return created.find(owned => owned.getFlag(ID, "creatureSpellSource") === source) ?? null;
}

export async function removeCreatureSpell(actor, itemId) {
  assertEditableCreature(actor);
  if (isSummon(actor) || !isCreatureSpell(actor.items.get(itemId)))
    throw new Error("This spell is unavailable.");
  return actor.deleteEmbeddedDocuments("Item", [itemId]);
}

export async function useCreatureSpell(actor, itemId) {
  assertEditableCreature(actor);
  if (!game.user.isGM) throw new Error("The DA declares creature and NPC spells.");
  const spell = creatureSpellReference(actor.items.get(itemId));
  if (!spell) throw new Error("This spell is unavailable.");
  let selectedCost;
  if (spell.costOptions.length > 1) {
    const selection = await foundry.applications.api.DialogV2.input({
      classes: ["heroes-of-legend", "hol-native-dialog"],
      window: { title: "Choose spell cost" },
      content: `<label>Spell cost<select name="spCost">${spell.costOptions.map(cost =>
        `<option value="${cost}">${cost} SP</option>`).join("")}</select></label>`,
      ok: { label: "Declare spell" },
      rejectClose: false,
    });
    if (!selection) return;
    selectedCost = Number(selection.spCost);
  }
  const targeting = attackTokenSnapshot(actor);
  const { declareCreatureSpell } = await import("./npc-attacks.mjs");
  return declareCreatureSpell(actor, itemId, selectedCost, targeting);
}
