import {openEncounterPanel} from "../applications/encounter.mjs";
import { liveEncounterState, requestCombat } from "../services/combat.mjs";
export class HOLCombat extends foundry.documents.Combat {
  setupTurns() {
    const state = liveEncounterState(this);
    if (state) {
      // Core may select a successor when a native Combatant is removed.
      // HOL records the chosen Combatant by ID and leaves the slot open.
      this.round = state.round;
      const current = this.combatants.get(state.current);
      this.turn = current
        ? this.combatants.reduce((index, entry) => index + Number(entry.id !== current.id && this._sortCombatants(entry, current) < 0), 0)
        : null;
    }
    return super.setupTurns();
  }
  async startCombat() {
    await openEncounterPanel(this);
    return this;
  }
  async nextTurn() {
    if (!this.getFlag("heroes-of-legend", "encounter"))
      return this.startCombat();
    if (!liveEncounterState(this)?.current) {
      ui.notifications.info(
        "Choose a participant.",
      );
      return this;
    }
    await requestCombat(this, "finish");
    return this;
  }
  async nextRound() {
    return this.nextTurn();
  }
  async previousTurn() {
    ui.notifications.warn(
      "Finish the current turn, then choose another participant.",
    );
    return this;
  }
  async previousRound() {
    return this.previousTurn();
  }
  async rollInitiative() {
    await openEncounterPanel(this);
    return this;
  }
  async rollAll() {
    return this.rollInitiative();
  }
  async rollNPC() {
    return this.rollInitiative();
  }
}
