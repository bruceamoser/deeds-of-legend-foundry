import { fletchedAmmunitionReference } from "./ammunition-references.mjs";
import { equipmentBulkReference } from "./equipment-bulk.mjs";
import { waterSupplyReference } from "./water-references.mjs";

/** Apply approved system rules to the rendered copy after verifying the pinned source. */
export function currentReferenceMarkdown(markdown, path) {
  if (path === "design/recipes/fletched-ammunition.md") return fletchedAmmunitionReference(markdown);
  return waterSupplyReference(equipmentBulkReference(markdown, path), path);
}
