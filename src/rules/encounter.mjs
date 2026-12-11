/** Alternating sides; document permissions and phase effects belong to the service. */
const SIDES = ["players", "opposition"];

export const oppositeEncounterSide = side => side === "players" ? "opposition" : "players";
export const encounterSideLabel = side => side === "players" ? "Allies" : "Enemies";
function participant(p) {
  if (
    !p ||
    typeof p.id !== "string" ||
    !/^[A-Za-z0-9_-]+$/.test(p.id) ||
    !SIDES.includes(p.side)
  )
    throw new Error("Invalid encounter participant.");
  return { id: p.id, side: p.side };
}
export function startEncounter(participants, faces, { ambushSide = null, warned = false } = {}) {
  if (ambushSide !== null && !SIDES.includes(ambushSide)) throw new Error("Choose the ambushing starting side.");
  if (typeof warned !== "boolean") throw new Error("Identify whether the group was warned.");
  const ambush = ambushSide !== null && !warned;
  if (!ambush && (
    !Array.isArray(faces) ||
    faces.length !== 3 ||
    faces.some((n) => !Number.isInteger(n) || n < 1 || n > 6)
  ))
    throw new Error("Opening roll requires three unmodified d6.");
  const roster = participants.map(participant);
  if (!roster.length || new Set(roster.map((p) => p.id)).size !== roster.length)
    throw new Error("Choose a nonempty unique roster.");
  const total = ambush ? null : faces.reduce((a, b) => a + b, 0),
    startingSide = ambush ? ambushSide : total >= 12 ? "players" : "opposition";
  const state = {
    schemaVersion: 1,
    revision: 1,
    round: 1,
    serial: 0,
    startingSide,
    nextSide: startingSide,
    current: null,
    acted: [],
    opening: ambush ? { ambushSide } : { faces: [...faces], total },
    roster: roster.map((p) => ({ ...p, eligibleRound: 1, withdrawn: false })),
    history: [],
  };
  state.nextSide = availableSide(state, startingSide);
  return state;
}
export function availableParticipants(state, side = state.nextSide) {
  return state.roster.filter(
    (p) =>
      p.side === side &&
      !p.withdrawn &&
      p.eligibleRound <= state.round &&
      !state.acted.includes(p.id),
  );
}
function availableSide(state, desired) {
  return availableParticipants(state, desired).length
    ? desired
    : availableParticipants(state, oppositeEncounterSide(desired)).length
      ? oppositeEncounterSide(desired)
      : null;
}
function audit(state, kind, data) {
  state.revision++;
  state.history.push({
    kind,
    round: state.round,
    serial: state.serial,
    ...data,
  });
  return state;
}
/** Remember the actor's previous budget while the new turn can still be cancelled. */
function beginTurnSelection(next, previous, id) {
  audit(next, "start", { id });
  next.turnSelection = {
    id, revision: next.revision,
    budget: structuredClone(previous.budgets?.[id] ?? null),
    speedProfile: structuredClone(previous.speedProfiles?.[id] ?? null),
    speedRuling: structuredClone(previous.speedRulings?.[id] ?? null),
  };
  return next;
}
export function canCancelTurn(state) {
  return Boolean(state?.current && state.turnSelection?.id === state.current &&
    state.turnSelection.revision === state.revision && !state.acted.includes(state.current));
}
export function cancelTurn(state) {
  if (!canCancelTurn(state)) throw new Error("Only an unused turn can be cancelled.");
  const next = structuredClone(state), { id, budget, speedProfile, speedRuling } = next.turnSelection;
  for (const [key, previous] of [["budgets", budget], ["speedProfiles", speedProfile], ["speedRulings", speedRuling]]) {
    if (!next[key]) continue;
    if (previous === null) delete next[key][id];
    else next[key][id] = previous;
  }
  next.current = null;
  next.turnSelection = null;
  if (next.startingSide) {
    const side = next.roster.find(p => p.id === id)?.side ?? next.startingSide;
    next.nextSide = availableSide(next, side);
  }
  return audit(next, "cancel", { id });
}
export function chooseParticipant(state, id) {
  if (state.current)
    throw new Error("Finish the current turn before choosing another.");
  const allowed = availableParticipants(state);
  if (!allowed.some((p) => p.id === id))
    throw new Error("Choose an unacted participant on the current side.");
  const next = structuredClone(state);
  next.current = id;
  next.serial++;
  return beginTurnSelection(next, state, id);
}
export function finishTurn(state) {
  if (!state.current) throw new Error("No current turn to finish.");
  const next = structuredClone(state),
    id = next.current,
    side = next.roster.find((p) => p.id === id)?.side;
  if (!side) throw new Error("Current participant is missing from the roster.");
  if (!next.acted.includes(id)) next.acted.push(id);
  next.current = null;
  next.turnSelection = null;
  if (next.budgets?.[id]) {
    delete next.budgets[id].bonusMovement;
    delete next.budgets[id].disengaged;
  }
  audit(next, "end", { id, side });
  next.nextSide = availableSide(next, oppositeEncounterSide(side));
  if (!next.nextSide && next.roster.some((p) => !p.withdrawn)) {
    next.round++;
    next.acted = [];
    next.nextSide = availableSide(next, next.startingSide);
  }
  return next;
}
export function changeRoster(state, { id, side, mode, reason = "" }) {
  if (!["join-now", "join-next-round", "withdraw"].includes(mode))
    throw new Error("Unknown roster decision.");
  if (state.current === id)
    throw new Error(
      "Finish the current participant's turn before withdrawing or changing it.",
    );
  let next = structuredClone(state),
    existing = next.roster.find((p) => p.id === id);
  if (mode === "withdraw") {
    if (!existing || existing.withdrawn)
      throw new Error("Participant is not active in the roster.");
    existing.withdrawn = true;
  } else {
    participant({ id, side });
    if (existing && !existing.withdrawn)
      throw new Error("Participant is already in the roster.");
    const added = {
      id,
      side,
      eligibleRound: next.round + Number(mode === "join-next-round"),
      withdrawn: false,
    };
    if (existing) Object.assign(existing, added);
    else next.roster.push(added);
    // Returning this round never erases a turn already taken.
  }
  if (!next.current) {
    next.nextSide = availableSide(next, next.nextSide ?? next.startingSide);
    if (!next.nextSide && next.roster.some((p) => !p.withdrawn)) {
      next.round++;
      next.acted = [];
      next.nextSide = availableSide(next, next.startingSide);
    }
  }
  return audit(next, "roster", { id, side, mode, reason: reason.trim() });
}

/** Table-selected turns, once per participant each round; no side or action gates. */
export function startTurnSelection(participants) {
  const roster=participants.map(participant);
  if(!roster.length || new Set(roster.map(p=>p.id)).size!==roster.length)throw new Error("Choose a nonempty unique roster.");
  return {schemaVersion:3,revision:1,round:1,serial:0,current:null,acted:[],roster:roster.map(p=>({...p,withdrawn:false})),history:[]};
}
function recordedOpeningSide(state) {
  if (SIDES.includes(state.opening?.ambushSide)) return state.opening.ambushSide;
  const faces = state.opening?.faces;
  const total = Array.isArray(faces) && faces.length === 3 &&
    faces.every(face => Number.isInteger(face) && face >= 1 && face <= 6)
    ? faces.reduce((sum, face) => sum + face, 0)
    : faces === undefined ? state.opening?.total : undefined;
  if (Number.isInteger(total) && total >= 3 && total <= 18)
    return total >= 12 ? "players" : "opposition";
  if (SIDES.includes(state.startingSide)) return state.startingSide;
}

/** Project a native roster onto the saved encounter without advancing it twice. */
export function reconcileTurnRoster(state, participants) {
  const next = structuredClone(state);
  const roster = participants.map(participant);
  const ids = new Set(roster.map(p => p.id));
  if (ids.size !== roster.length) throw new Error("Choose a unique roster.");
  const opening = recordedOpeningSide(state);
  if (opening) next.startingSide = opening;
  const savedMembers = new Map(state.roster.map(p => [p.id, p]));
  next.roster = roster.map(p => {
    const savedMember = savedMembers.get(p.id);
    const eligibleRound = savedMember?.eligibleRound ?? (opening ? state.round : undefined);
    return {
      ...p, withdrawn: savedMember?.withdrawn === true,
      ...(eligibleRound === undefined ? {} : { eligibleRound }),
    };
  });
  // An explicit withdrawal is different from losing a native Combatant. Only
  // an admission can reverse it, even if the same document ID appears again.
  const withdrawn = state.roster.filter(p => p.withdrawn && !ids.has(p.id));
  next.roster.push(...withdrawn.map(p => ({ ...p })));
  const withdrawnIds = new Set(withdrawn.map(p => p.id));
  next.acted = [...new Set((state.acted ?? []).filter(id => ids.has(id) || withdrawnIds.has(id)))];
  if (next.current && !ids.has(next.current)) {
    next.current = null;
    next.turnSelection = null;
  }
  if (next.current) return next;
  const active = next.roster.filter(p => !p.withdrawn);
  const eligible = active.filter(p => (p.eligibleRound ?? next.round) <= next.round);
  if (active.length && eligible.every(p => next.acted.includes(p.id))) {
    next.round++;
    next.acted = [];
    if (opening) next.nextSide = availableSide(next, opening);
    return next;
  }
  if (opening) {
    // A removed Combatant drops out of acted, but may already have ended a turn.
    // That round is still in progress even if its remaining roster has no acted IDs.
    const lastFinish = state.history?.findLast(event => event.kind === "end" && event.round === state.round);
    const hasCompletedTurn = Boolean(state.acted?.length || lastFinish);
    const lastSide = lastFinish?.side ?? state.roster.find(p => p.id === lastFinish?.id)?.side;
    const desired = !hasCompletedTurn ? opening
      : SIDES.includes(next.nextSide) ? next.nextSide
      : SIDES.includes(lastSide) ? oppositeEncounterSide(lastSide) : opening;
    next.nextSide = availableSide(next, desired);
  }
  return next;
}
export function availableTurnParticipants(state) {
  return state.current ? [] : state.roster.filter(p =>
    !p.withdrawn && (p.eligibleRound ?? state.round) <= state.round && !(state.acted ?? []).includes(p.id)
  );
}
export function eligibleEncounterIds(state) {
  if (!state || state.current) return new Set();
  const available = state.startingSide ? availableParticipants(state) : availableTurnParticipants(state);
  return new Set(available.map(participant => participant.id));
}
export function selectTurn(state,id) {
  if(state.current)throw new Error("Finish the current turn before choosing another.");
  if(!availableTurnParticipants(state).some(p=>p.id===id))throw new Error("Choose a participant who has not acted this round.");
  const next=structuredClone(state);next.schemaVersion=3;next.current=id;next.serial=(next.serial??0)+1;next.acted??=[];
  delete next.budgets;delete next.opening;delete next.nextSide;delete next.startingSide;
  return beginTurnSelection(next,state,id);
}
export function finishSelectedTurn(state) {
  if(!state.current)throw new Error("No current turn to finish.");
  const next=structuredClone(state),id=next.current;next.current=null;next.turnSelection=null;next.schemaVersion=3;
  next.acted=[...new Set([...(next.acted??[]),id])];
  delete next.budgets;delete next.opening;delete next.nextSide;delete next.startingSide;
  audit(next,"end",{id});
  const active=next.roster.filter(p=>!p.withdrawn);
  if(active.length&&active.every(p=>(p.eligibleRound??next.round)>next.round||next.acted.includes(p.id))){next.round++;next.acted=[];}
  return next;
}
