import { effectArtworkUpdate, retainedStatusIcon } from "../rules/condition-icons.mjs";

export async function refreshDefaultEffectIcons(actor) {
  if (actor.pack || !actor.testUserPermission(game.user, "OWNER")) return;
  const updates = [];
  for (const effect of actor.effects) {
    const managed = effectArtworkUpdate(effect.toObject());
    const status = [...effect.statuses].find(id => ["dead", "burrow", "hover", "fly"].includes(id));
    const img = managed?.img ?? retainedStatusIcon({ id: status, img: effect.img });
    if (img !== effect.img) updates.push({ _id: effect.id, img });
  }
  if (updates.length) await actor.updateEmbeddedDocuments("ActiveEffect", updates);
}
