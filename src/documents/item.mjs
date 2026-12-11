import { applyNewItemArtwork } from "../services/item-icons.mjs";

export class HOLItem extends foundry.documents.Item {
  async _preCreate(data, options, user) {
    const allowed = await super._preCreate(data, options, user);
    if (allowed === false) return false;
    await applyNewItemArtwork(this, {...this.toObject(), ...data});
  }
}
