const LEGACY = Object.freeze({
  burning: "fire", freezing: "frozen", bleeding: "blood", poisoned: "poison",
  frightened: "terror", slowed: "downgrade", dazed: "daze", grappled: "net",
  blinded: "blind", deafened: "deaf", asleep: "sleep", paralyzed: "paralysis",
  unconscious: "unconscious", petrified: "statue", prone: "falling",
  hidden: "mystery-man", invisible: "invisible", dead: "skull",
  burrow: "mole", hover: "wingfoot", fly: "wing",
});

export function conditionIcon(key) {
  const subject = Object.hasOwn(LEGACY, key) ? key : "condition";
  return `systems/heroes-of-legend/assets/icons/conditions/${subject}.svg`;
}

export function retainedStatusIcon(status) {
  return Object.hasOwn(LEGACY, status.id) && status.img === `icons/svg/${LEGACY[status.id]}.svg`
    ? conditionIcon(status.id) : status.img;
}

export function effectArtworkUpdate(data) {
  const flags = data.flags?.["heroes-of-legend"];
  const key = flags?.hpDeath ? "dead" : flags?.condition?.key;
  if (!Object.hasOwn(LEGACY, key)) return null;
  if (!data.img || ["icons/svg/aura.svg", `icons/svg/${LEGACY[key]}.svg`].includes(data.img))
    return { img: conditionIcon(key) };
  return null;
}
