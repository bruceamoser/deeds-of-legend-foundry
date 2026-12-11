/** Commands count toward the controller's next turn end, including off-turn commands. */
export function summonTurnKey(combatUuid, state, participantId = state?.current) {
  if (!combatUuid || !participantId || !Number.isSafeInteger(state?.round))
    throw new Error("The summon controller's encounter is unavailable.");
  const participant = state.roster?.find(entry => entry.id === participantId);
  const nextRound = state.round + (state.acted?.includes(participantId) ? 1 : 0);
  return `${combatUuid}:${Math.max(nextRound, participant?.eligibleRound ?? nextRound)}:${participantId}`;
}
export function recordSummonCommand(lifecycle, {controllerUuid, controllerParticipantId, combatUuid, turnKey, operationId, register = false}) {
  if (typeof register !== "boolean") throw new Error("Invalid summon registration mode.");
  if (!controllerUuid || !controllerParticipantId || !combatUuid || !turnKey || !operationId) throw new Error("Incomplete summon command identity.");
  if (lifecycle?.receipts?.[operationId]) {
    const receipt = lifecycle.receipts[operationId];
    if (receipt.controllerUuid !== controllerUuid || receipt.controllerParticipantId !== controllerParticipantId ||
        receipt.combatUuid !== combatUuid || receipt.turnKey !== turnKey || receipt.register !== register)
      throw new Error("The summon command receipt changed.");
    return lifecycle;
  }
  if (lifecycle?.expired) throw new Error("This summon disappeared. Return to creature and explicitly summon it again.");
  if (register && lifecycle) throw new Error("This summon is already registered; its initial free command cannot be renewed.");
  if (!register && !lifecycle) throw new Error("Register this summon and its controller first.");
  if (lifecycle && (lifecycle.controllerUuid !== controllerUuid || lifecycle.controllerParticipantId !== controllerParticipantId ||
      lifecycle.combatUuid !== combatUuid)) throw new Error("This summon belongs to another controller or encounter.");
  return {...lifecycle, controllerUuid, controllerParticipantId, combatUuid, commandTurn: turnKey, expired: false,
    receipts: {...lifecycle?.receipts, [operationId]: {controllerUuid, controllerParticipantId, combatUuid, turnKey, register}}};
}
export function expireUncommandedSummon(lifecycle, controllerUuid, turnKey) {
  if (!lifecycle || lifecycle.controllerUuid !== controllerUuid || lifecycle.commandTurn === turnKey) return lifecycle;
  if (lifecycle.expired) return lifecycle;
  return {...lifecycle, expired: true, expiredTurn: turnKey};
}
