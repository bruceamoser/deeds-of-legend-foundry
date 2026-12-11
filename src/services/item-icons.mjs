import { itemIconForData } from "../rules/item-icons.mjs";
import { loadCatalogs } from "./catalog.mjs";

export async function applyNewItemArtwork(item, data = item.toObject()) {
  const catalogId = data.type === "ability"
    ? data.flags?.["heroes-of-legend"]?.catalogId
    : data.type === "equipment" && data.system?.catalogId;
  let catalogs;
  if (catalogId) {
    try {
      catalogs = await loadCatalogs();
    } catch (error) {
      console.warn("heroes-of-legend | Could not load item artwork catalog", error);
    }
  }
  const img = itemIconForData(data, catalogs);
  if (img && img !== item.img) item.updateSource({ img });
}
