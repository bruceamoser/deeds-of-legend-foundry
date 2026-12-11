// Issue #400 assigns zero Bulk to items light and compact enough to pack with personal gear.
const ZERO_BULK_EQUIPMENT = new Set([
  "item-book-of-quiet-doors",
  "item-cincture-of-might",
  "item-clearing-tonic",
  "item-craft-tools",
  "item-disguise-clothes",
  "item-first-aid-supplies",
  "item-glass-of-fine-detail",
  "item-gravebound-brooch",
  "item-greater-healing-bottle",
  "item-lesser-healing-bottle",
  "item-local-map",
  "item-lock-tools",
  "item-padlock",
  "item-signal-kit",
  "item-small-necessities",
  "item-smoke-supply",
  "item-spring-hook-bracer",
  "item-superior-healing-bottle",
  "item-travel-clothes",
  "item-writing-kit",
]);

export function catalogEquipmentBulk(id, authoredBulk) {
  return ZERO_BULK_EQUIPMENT.has(id) ? 0 : authoredBulk;
}

export function equipmentBulkReference(markdown, path) {
  if (path === "design/market.md") {
    return markdown
      .replace(
        "The linked item is the source for its price, use and Bulk. Most entries are Bulk 1.\nA worn plain outfit is the explicit exception; an extra outfit is Bulk 1.",
        "The linked item gives its price, use and Bulk. Light, compact gear can be Bulk 0. Use the item's weight and packed size when assigning Bulk to unlisted equipment.",
      )
      .replace("31 coins, 7 Bulk.", "31 coins, 6 Bulk.")
      .replace("necessities 2. At Brawn −1, this alone fills capacity 7.", "necessities 2.")
      .replace("44 coins, 6 Bulk.", "44 coins, 5 Bulk.")
      .replace(
        "51 coins, 8 Bulk.** Useful, but too much for a\n  Brawn −1 character without sharing a load or accepting a Speed penalty.",
        "51 coins, 6 Bulk.** Add a 20-coin d4 bottle to the explorer bundle.",
      )
      .replace("costs 5 coins and weighs 1 Bulk", "costs 5 coins and has Bulk 0");
  }
  if (path === "design/player-book/manuscript/10-equipment.md") {
    return markdown.replace(
      /Most individual equipment entries and supply\s+bundles use 1 Bulk; the entry tells you otherwise\./,
      "Use the Bulk shown in the item entry. For unlisted gear, judge its weight and packed size. Light, compact equipment can have Bulk 0.",
    );
  }
  if (path === "design/cards/spring-in-the-sleeve.md") {
    return markdown.replace("spring-hook bracer (Bulk 1)", "spring-hook bracer (Bulk 0)");
  }
  if (path === "design/rules/learning.md") {
    return markdown.replace("finished flasks have Bulk 1 each", "finished flasks have Bulk 0 each");
  }
  if (/^design\/recipes\/(lesser-healing-bottle|clearing-tonic|smoke-flask)\.md$/.test(path)) {
    return markdown
      .replace("Each finished bundle/bottle is Bulk 1.", "Each finished bottle has Bulk 0.")
      .replace("one single-use flask, Bulk 1,", "one single-use flask, Bulk 0,");
  }
  const itemPath = path.match(/^design\/equipment\/([a-z0-9-]+)\.md$/);
  if (!itemPath || !ZERO_BULK_EQUIPMENT.has(`item-${itemPath[1]}`)) return markdown;
  return markdown.replace(/(\*\*Bulk:\*\*\s*)1\b/, (_, label) => `${label}0`)
    .replace("One ordinary worn outfit is descriptive and contributes 0 Bulk; a carried spare is Bulk 1.", "Ordinary travel clothes have Bulk 0, worn or packed.");
}
