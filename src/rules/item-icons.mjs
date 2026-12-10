import { DEFAULT_SPELL_ICON, spellIcon } from "./spell-icons.mjs";

const ROOT = "systems/heroes-of-legend/assets/";
const MARKS = new Set(["armor", "arms", "athletics", "calling", "craft", "flame", "frost", "guard", "influence", "life", "marksmanship", "medicine", "mind", "radiance", "scholarship", "storm", "subterfuge", "wilderness"]);
const equipment = {
  "folding-launcher": "bow", "spring-hook-bracer": "tools",
  "ammunition-bundle": "arrows", "book-of-quiet-doors": "book", "chain-coil": "chain", "cincture-of-might": "belt", "clearing-tonic": "potion", "climbing-fittings": "tools", "craft-tools": "tools", "digging-tools": "pick", "disguise-clothes": "mask", "ember-edge": "sword", "food-bundle": "food", "glass-of-fine-detail": "lens", "gravebound-brooch": "jewel", "greater-healing-bottle": "potion", "lesser-healing-bottle": "potion", "lever-and-wedges": "tools", "lighting-bundle": "torch", "local-map": "map", "lock-tools": "key", "material-bundle": "materials", "mixing-kit": "potion", "musical-instrument": "lute", "ordinary-heavy-armor": "armor", "ordinary-light-armor": "armor", "ordinary-medium-armor": "armor", "ordinary-melee-weapon": "sword", "ordinary-ranged-weapon": "bow", "ordinary-shield": "shield", "padlock": "lock", "restraints": "chain", "rope-coil": "rope", "signal-kit": "horn", "sleeping-roll": "bedroll", "small-necessities": "pouch", "small-tent": "tent", "smoke-supply": "smoke", "superior-healing-bottle": "potion", "trade-sack": "pouch", "travel-clothes": "clothes", "travel-pack": "pack", "water-flask": "flask", "weather-clothes": "cloak", "winter-lining": "cloak", "writing-kit": "quill",
};
const universal = {
  "a-name-worth-knowing": "book", "the-impossible-escape": "step", "the-last-word": "horn", "the-lucky-trinket": "jewel", "the-mountain-walks": "fist", "the-strong-arm": "fist", "the-web-of-whispers": "mask", "touched-by-the-divine": "summon",
  "a-party-piece": "lute", "another-tongue": "quill", "catch-a-falling-friend": "hands", "catch-that": "hands", "conditioned-body": "fist", "hold-a-conversation": "hands", "keep-your-bearings": "map", "look-over-here": "horn", "message-by-heart": "book", "notice-the-human-detail": "lens", "one-more-dawn": "bandage", "pack-with-purpose": "pack", "quick-exit": "step", "tell-a-worthy-story": "book",
  aid: "hands", "basic-melee": "sword", "basic-ranged": "bow", "basic-throw": "arrow", "basic-unarmed": "fist", "command-a-summon": "summon", "convert-an-action": "exchange", defend: "shield", disengage: "step", force: "fist", "handle-an-item": "hands", move: "step", "opportunity-attack": "sword", "reduce-a-condition": "bandage", "shield-block": "shield", stabilize: "bandage", stand: "step", "use-a-healing-potion": "potion",
};
const priorCoreArt = {
  "arrows": "icons/containers/ammunition/arrows-quiver-green-brown.webp",
  "book": "icons/sundries/books/book-worn-green.webp",
  "chain": "icons/commodities/metal/chain-steel.webp",
  "belt": "icons/equipment/waist/belt-thick-studded-leather.webp",
  "potion": "icons/consumables/potions/potion-flask-corked-green.webp",
  "tools": "icons/tools/smithing/hammer-sledge-steel-grey.webp",
  "pick": "icons/tools/hand/pickaxe-worn-steel-grey.webp",
  "mask": "icons/commodities/treasure/mask-jeweled-gold.webp",
  "sword": "icons/weapons/swords/sword-guard-worn-gold.webp",
  "food": "icons/consumables/grains/breadsticks-crackers-wrapped-ration-brown.webp",
  "lens": "icons/tools/navigation/spyglass-telescope-brass.webp",
  "jewel": "icons/commodities/treasure/brooch-skull-dagger-grey.webp",
  "torch": "icons/sundries/lights/torch-brown-lit.webp",
  "map": "icons/tools/navigation/map-marked-gold.webp",
  "key": "icons/tools/hand/lockpicks-steel-grey.webp",
  "materials": "icons/commodities/metal/ingot-worn-iron.webp",
  "lute": "icons/tools/instruments/lute-gold-brown.webp",
  "armor": "icons/equipment/chest/breastplate-scale-leather.webp",
  "bow": "icons/weapons/bows/shortbow-leather.webp",
  "shield": "icons/equipment/shield/shield-round-boss-wood-brown.webp",
  "lock": "icons/sundries/misc/lock-bronze-reinforced.webp",
  "rope": "icons/sundries/survival/rope-coiled-wrapped-brown.webp",
  "horn": "icons/commodities/treasure/horn-carved-banded.webp",
  "bedroll": "icons/sundries/survival/bedroll-worn-tan.webp",
  "pouch": "icons/containers/bags/pouch-simple-leather-tan.webp",
  "tent": "icons/sundries/survival/shelter-tent-small.webp",
  "smoke": "icons/commodities/tech/smoke-bomb-yellow.webp",
  "clothes": "icons/equipment/chest/shirt-simple-white.webp",
  "pack": "icons/containers/bags/pack-simple-leather-brown.webp",
  "flask": "icons/sundries/survival/waterskin-leather-brown.webp",
  "cloak": "icons/equipment/back/cloak-plain-green.webp",
  "quill": "icons/skills/trades/academics-scribe-quill-gray.webp",
  "hands": "icons/skills/social/diplomacy-handshake.webp",
  "fist": "icons/skills/melee/unarmed-punch-fist.webp",
  "step": "icons/skills/movement/feet-spurred-boots-brown.webp",
  "arrow": "icons/containers/ammunition/arrows-quiver-simple-brown.webp",
  "summon": "icons/creatures/magical/spirit-poison-smoke-green.webp",
  "exchange": "icons/skills/social/trading-justice-scale-gold.webp",
  "bandage": "icons/tools/medical/bandages-gauze-rough.webp"
};
const signatures = { arcanist: "scholarship", blade: "arms", intellect: "mind", leader: "influence", odd: "calling", protector: "guard", shadow: "subterfuge", shepherd: "life", unbalanced: "athletics", warden: "wilderness" };
export const DEFAULT_ABILITY_ICON = `${ROOT}marks/crest.webp`;
export const DEFAULT_EQUIPMENT_ICON = `${ROOT}icons/materials.svg`;
const icon = subject => `${ROOT}icons/${subject}.svg`;
const actorIcons = { character: icon("character"), creature: icon("creature") };
const workshopDisciplineIcon = id => ["fencing", "tactics"].includes(id)
  ? `systems/heroes-of-legend/workshop/assets/${id}.svg` : undefined;
const requiredDiscipline = record => record?.requirements?.find(r => r.kind === "discipline")?.id?.replace(/^discipline-/, "");
const abilityKey = id => String(id ?? "").replace(/^ability-/, "");
const signatureMark = id => {
  const family = id.match(/^signature-([a-z]+)-/)?.[1];
  return Object.hasOwn(signatures, family) ? `${ROOT}marks/${signatures[family]}.webp` : undefined;
};

// Exact v3.9 defaults, including the crest formerly assigned to spell records
// outside the Ability catalog and to cards without a legacy requirement.
function priorAbilityArtwork(record) {
  const workshop = workshopDisciplineIcon(record.disciplineId);
  if (workshop) return workshop;
  const discipline = requiredDiscipline(record);
  if (MARKS.has(discipline)) return `${ROOT}marks/${discipline}.webp`;
  const id = abilityKey(record.id);
  if (Object.hasOwn(universal, id)) return priorCoreArt[universal[id]];
  return signatureMark(id) ?? DEFAULT_ABILITY_ICON;
}
/** Select authored Deeds artwork from the catalog identity. */
export function catalogItemIcon(record, type = record?.kind === "ability" ? "ability" : "equipment") {
  if (type === "ability") {
    const workshop = workshopDisciplineIcon(record?.disciplineId);
    if (workshop) return workshop;
    const discipline = record?.disciplineId ?? requiredDiscipline(record) ?? record?.id?.split(":")[0];
    if (discipline === "spellcraft" || record?.id === "ability-sustain-spell") return DEFAULT_SPELL_ICON;
    if (MARKS.has(discipline)) return `${ROOT}marks/${discipline}.webp`;
    const id = abilityKey(record?.id);
    if (Object.hasOwn(universal, id)) return icon(universal[id]);
    return signatureMark(id) ?? DEFAULT_ABILITY_ICON;
  }
  const id = String(record?.id ?? "").replace(/^item-/, "");
  return Object.hasOwn(equipment, id) ? icon(equipment[id]) : DEFAULT_EQUIPMENT_ICON;
}
/** Existing chosen art is never replaced by a catalog default. */
export function hasGenericItemIcon(img) {
  return img === undefined || img === null || img === "" || ["icons/svg/item-bag.svg", "icons/svg/item.svg"].includes(img);
}
export function itemIconForData(data, catalogs) {
  const type = data.type;
  if (!["ability", "equipment"].includes(type)) return null;
  const flags = data.flags?.["heroes-of-legend"];
  const id = type === "ability" ? flags?.catalogId : data.system?.catalogId;
  const record = type === "ability"
    ? catalogs?.choices?.find(record => record.kind === "ability" && record.id === id)
    : catalogs?.inventory?.equipment?.find(record => record.id === id);
  const spell = type === "ability" && (flags?.spell ?? catalogs?.forge?.spells?.find(record => record.id === id));
  const isSpell = spell || (type === "ability" && flags?.workshopRecord?.kind === "spell");
  const defaultImg = isSpell ? spellIcon(spell || { id }) : catalogItemIcon(record ?? { id }, type);
  if (hasGenericItemIcon(data.img)) return defaultImg;
  if (data.img === defaultImg) return null;
  if (type === "ability") {
    const known = record || isSpell;
    const prior = priorAbilityArtwork(record ?? { id });
    return known && data.img === prior ? defaultImg : null;
  }
  const key = String(id).replace(/^item-/, "");
  const subject = Object.hasOwn(equipment, key) ? equipment[key] : "materials";
  return (record || !id) && data.img === priorCoreArt[subject] ? defaultImg : null;
}

export function actorDefaultArtwork(type) {
  return Object.hasOwn(actorIcons, type) ? actorIcons[type] : undefined;
}

export function actorArtworkUpdate(data) {
  const img = actorDefaultArtwork(data.type);
  if (!img || (data.img && data.img !== "icons/svg/mystery-man.svg")) return null;
  const texture = data.prototypeToken?.texture?.src;
  return !texture || texture === "icons/svg/mystery-man.svg"
    ? { img, "prototypeToken.texture.src": img }
    : { img };
}

/** The same icon on a card and directory, respecting any chosen Item artwork. */
export function itemDisplayIcon(data, catalogs) {
  return itemIconForData(data, catalogs) ?? data.img;
}
