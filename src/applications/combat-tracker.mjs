import {
  canCancelParticipantTurn,
  combatantVisible,
  combatSide,
  combatTurnParticipants,
  liveEncounterState,
  requestCombat,
} from "../services/combat.mjs";
import { eligibleEncounterIds, encounterSideLabel, oppositeEncounterSide } from "../rules/encounter.mjs";
import { chooseCombatParticipant } from "../dialogs/turn-choice.mjs";
import { finishCombatParticipant } from "../dialogs/turn-end.mjs";

const ID = "heroes-of-legend";

function trackerButton(parent, action, label, callback, accessibleLabel = label) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "hol-tracker-button";
  button.dataset.holTrackerAction = action;
  button.textContent = label;
  button.setAttribute("aria-label", accessibleLabel);
  button.addEventListener("click", async event => {
    event.stopPropagation();
    button.disabled = true;
    try {
      await callback();
    } catch (error) {
      ui.notifications.error(error.message);
    } finally {
      if (button.isConnected) button.disabled = false;
    }
  });
  parent.append(button);
}

function renderRow(combat, row, state, eligible) {
  const name = row.querySelector(".token-name");
  name?.querySelector(".hol-tracker-row")?.remove();
  const participant = combat.combatants.get(row.dataset.combatantId);
  if (!name || !combatantVisible(participant)) return;

  const details = document.createElement("div");
  details.className = "hol-tracker-row";
  const side = document.createElement("small");
  const acted = state?.acted?.includes(participant.id);
  side.textContent = `${encounterSideLabel(combatSide(participant))}${acted ? " · Acted" : ""}`;
  details.append(side);
  name.append(details);

  if (!game.user.isGM && !participant.actor?.isOwner) return;
  if (eligible.has(participant.id) && participant.actor) {
    trackerButton(details, "take-turn", "Take Turn", () => chooseCombatParticipant(combat, participant.id),
      `Take Turn · ${participant.name}`);
  } else if (state?.current === participant.id) {
    trackerButton(details, "finish-turn", "Finish Turn", () => finishCombatParticipant(combat));
    if (canCancelParticipantTurn(combat, state))
      trackerButton(details, "cancel-turn", "Cancel Turn", () => requestCombat(combat, "cancel"));
  }
}

/** Add HOL controls to Foundry's rows, preserving native membership and order. */
export function renderHOLCombatTracker(app, element) {
  element.querySelector("[data-hol-tracker-status]")?.remove();
  element.querySelector("[data-hol-tracker-action='opening-roll']")?.remove();
  const combat = app.viewed;
  if (!combat) return;

  const state = liveEncounterState(combat);
  const eligible = eligibleEncounterIds(state);
  for (const row of element.querySelectorAll(".combat-tracker .combatant[data-combatant-id]"))
    renderRow(combat, row, state, eligible);

  const current = combat.combatants.get(state?.current);
  const message = current && !combatantVisible(current) ? "Turn in progress" :
    !current && state?.nextSide ? `${encounterSideLabel(state.nextSide)} act next` : null;
  const header = element.querySelector(".combat-tracker-header");
  if (message && header) {
    const status = document.createElement("div");
    status.dataset.holTrackerStatus = "";
    status.setAttribute("role", "status");
    status.textContent = message;
    header.append(status);
  }

  const footer = element.querySelector(".combat-controls");
  if (state || !footer || footer.querySelector("[data-action='startCombat']")) return;
  const hasOwnedParticipant = combatTurnParticipants(combat).some(({ id }) => {
    const participant = combat.combatants.get(id);
    return combatantVisible(participant) && participant.actor?.isOwner;
  });
  if (game.user.isGM || hasOwnedParticipant)
    trackerButton(footer, "opening-roll", "Opening roll", () => combat.startCombat());
}

export function addCombatantSideOptions(tracker, items) {
  if (!game.user.isGM) return;
  const participantFor = row => tracker.viewed?.combatants.get(row.dataset.combatantId);
  for (const side of ["players", "opposition"]) {
    items.push({
      label: `Move to ${encounterSideLabel(side)}`,
      icon: side === "players" ? "fa-solid fa-shield-halved" : "fa-solid fa-skull",
      visible: row => {
        const participant = participantFor(row);
        return Boolean(participant && liveEncounterState(tracker.viewed)?.current !== participant.id &&
          oppositeEncounterSide(combatSide(participant)) === side);
      },
      onClick: async (_event, row) => {
        try {
          const participant = participantFor(row);
          if (!game.user.isGM || !participant) throw new Error("Choose a combatant as DA.");
          if (liveEncounterState(tracker.viewed)?.current === participant.id)
            throw new Error("End or cancel the current turn before moving its participant.");
          await participant.setFlag(ID, "side", side);
        } catch (error) {
          ui.notifications.error(error.message);
        }
      },
    });
  }
}

export function registerTrackerTokenRefresh() {
  Hooks.on("updateToken", (token, changes) => {
    const tracker = ui.combat;
    const positionChanged = ["x", "y", "elevation"].some(key => Object.hasOwn(changes, key));
    if (!positionChanged || tracker?.viewed?.combatant?.token?.uuid !== token.uuid) return;
    // Moving the active token makes its unused turn ineligible for cancellation.
    // The remaining row and core controls do not depend on the token's position.
    for (const app of [tracker, tracker.popout]) {
      app?.element?.querySelector("[data-hol-tracker-action='cancel-turn']")?.remove();
    }
  });
}
