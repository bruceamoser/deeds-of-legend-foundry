import { effectArtworkUpdate } from "../rules/condition-icons.mjs";
import { actorArtworkUpdate, itemIconForData } from "../rules/item-icons.mjs";
import { loadCatalogs } from "./catalog.mjs";
import { updateOwnedDocument } from "./documents.mjs";
import { refreshDefaultEffectIcons } from "./effect-icons.mjs";

/** Cosmetic upgrade of core defaults and exact prior catalog defaults only; chosen artwork and compendiums are untouched. */
export async function refreshDefaultItemIcons(documents, catalogs) {
  let updated = 0;
  for (const item of documents) {
    if (item.pack || !item.id || !item.testUserPermission(game.user, "OWNER")) continue;
    const img = itemIconForData(item.toObject(), catalogs);
    if (!img || img === item.img) continue;
    await updateOwnedDocument(item, { img });
    updated++;
  }
  return updated;
}
export async function refreshDefaultActorArtwork(actors) {
  for (const actor of actors) {
    if (actor.pack || !actor.id || !actor.testUserPermission(game.user, "OWNER")) continue;
    const update = actorArtworkUpdate(actor.toObject());
    if (update) await updateOwnedDocument(actor, update);
  }
}

export function registerItemIcons() {
  let catalogs;
  const id="heroes-of-legend", revision=1;
  game.settings.register(id,"artworkRevision",{scope:"world",config:false,type:Number,default:0});
  Hooks.on("preCreateActor",(actor)=>{
    for(const item of actor.items){
      const img=itemIconForData(item.toObject(),catalogs);
      if(img && img!==item.img)item.updateSource({img});
    }
    for(const effect of actor.effects){
      const update=effectArtworkUpdate(effect.toObject());
      if(update)effect.updateSource(update);
    }
  });
  Hooks.on("preCreateItem", (document, data) => {
    const img = itemIconForData({ ...document.toObject(), ...data }, catalogs);
    if (img) document.updateSource({ img });
  });
  Hooks.once("ready", async () => {
    try {
      catalogs = await loadCatalogs();
      if (!game.user.isGM || !game.users.activeGM?.isSelf || game.settings.get(id,"artworkRevision")>=revision) return;
      await refreshDefaultActorArtwork(game.actors);
      const items = new Map();
      const add = item => items.set(item.uuid, item);
      for (const item of game.items) add(item);
      for (const actor of game.actors) {
        for (const item of actor.items) add(item);
        await refreshDefaultEffectIcons(actor);
      }
      for (const scene of game.scenes) for (const token of scene.tokens) {
        if (!token.actor || token.actorLink) continue;
        for (const item of token.actor.items) add(item);
        await refreshDefaultEffectIcons(token.actor);
      }
      await refreshDefaultItemIcons(items.values(), catalogs);
      if(game.users.activeGM?.isSelf)await game.settings.set(id,"artworkRevision",revision);
    } catch (error) {
      console.warn("heroes-of-legend | Default document artwork could not be refreshed", error);
    }
  });
}
