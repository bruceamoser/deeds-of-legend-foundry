import { ORDINARY_AMMUNITION } from "./equipment-identity.mjs";
import { refillInventory } from "./inventory.mjs";

export const CRAFTED_AMMUNITION_MAXIMUM = 20;
export const FLETCHED_AMMUNITION_RECIPE = "recipe-fletched-ammunition";

export function isCraftableAmmunition(item) {
  return item?.catalogId === ORDINARY_AMMUNITION && item.quantity > 0;
}

export function craftAmmunition(item) {
  if (!isCraftableAmmunition(item)) throw new Error("Choose an owned ammunition bundle.");
  return refillInventory({ die: item.inventoryDie, steps: 1, maximumDie: CRAFTED_AMMUNITION_MAXIMUM });
}
