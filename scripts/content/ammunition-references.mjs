export function fletchedAmmunitionReference(markdown) {
  return markdown
    .replace("Inventory supply, maximum d8", "New bundles up to d8. Existing bundles up to d20.")
    .replace(
      "Weak raises one matching supply by 1 inventory step; Standard by 2; Strong by 3, up to the printed cap. The first step from out creates d4; later steps are d6, d8, d10, d12, d20.",
      "For a new bundle, Weak adds one inventory step, Standard adds two and Strong adds three, starting at d4 and capped at d8. For an existing bundle, add one die size per attempt. The progression is Empty, d4, d6, d8, d10, d12, d20.",
    );
}
