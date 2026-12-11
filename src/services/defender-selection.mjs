/** Players defend as their assigned hero; the DA uses exactly one selected token. */
export function selectedDefender({ isGM = false, controlled = [], character = null, tokens = [] } = {}) {
  if (isGM) {
    if (controlled.length !== 1) throw new Error("Select one token to defend as the GM.");
    const token = controlled[0].document ?? controlled[0];
    if (!token.actor) throw new Error("The selected token has no Actor. Select a token with an Actor to defend.");
    return { actor: token.actor, tokenUuid: token.uuid };
  }
  if (!character) throw new Error("No character is assigned to you. Assign your character in User Configuration to defend.");
  const assigned = tokens.filter((token) => token.actor?.uuid === character.uuid);
  return { actor: character,
    tokenUuid: assigned.length === 1 ? assigned[0].uuid : null };
}

/** Capture exact scene and Actor identities before asynchronous declaration work. */
export function attackTokenSnapshot(actor, {
  targets = game.user.targets ?? [],
  controlled = globalThis.canvas?.tokens?.controlled ?? [],
} = {}) {
  const sources = controlled.map(token => token.document ?? token)
    .filter(token => token.actor?.uuid === actor.uuid);
  const source = actor.token ?? (sources.length === 1 ? sources[0] : null);
  const declaredDefenders = [...targets].map(placeable => {
    const token = placeable.document ?? placeable;
    return {
      tokenUuid: token.uuid,
      actorUuid: token.actor?.uuid ?? null,
      ...(token.baseActor && token.baseActor.uuid !== token.actor?.uuid ? { baseActorUuid: token.baseActor.uuid } : {}),
    };
  });
  return { attackerTokenUuid: source?.uuid ?? null, declaredDefenders };
}

/** Resolve a declared defense without reading the user's current targets. */
export function attackDefender(attack, {
  user, controlled = [], tokens = [], resolveToken = fromUuidSync, visible = () => true,
}) {
  const character = user.character;
  const owned = actor => ["character", "creature"].includes(actor?.type) && actor.testUserPermission?.(user, "OWNER");
  const options = { isGM:user.isGM, controlled, character, tokens:tokens.filter(visible) };
  const declared = attack.declaredDefenders ?? [];
  const selected = controlled.map(token => token.document ?? token);
  const candidates = [];
  let unavailable = false;
  for (const { tokenUuid, actorUuid, baseActorUuid } of declared) {
    const token = resolveToken(tokenUuid);
    const actor = token?.actor;
    const eligible = user.isGM ||
      (character && (actorUuid === character.uuid || baseActorUuid === character.uuid)) ||
      owned(actor?.uuid === actorUuid ? actor : actorUuid && resolveToken(baseActorUuid ?? actorUuid));
    if (!eligible) continue;
    if (token?.documentName === "Token" && actorUuid && actor?.uuid === actorUuid &&
        ["character", "creature"].includes(actor.type) && (user.isGM || visible(token))) {
      candidates.push({ actor, tokenUuid });
    } else {
      unavailable = true;
    }
  }

  if (candidates.length === 1 && !unavailable) return candidates[0];
  if (candidates.length) {
    const matching = candidates.filter(candidate => selected.some(token => token.uuid === candidate.tokenUuid));
    if (matching.length === 1) return matching[0];
    throw new Error("Select exactly one of the attack's declared target tokens, then click Defend again.");
  }
  if (unavailable)
    throw new Error("The declared defender is unavailable. Check the original target and declare the attack again.");

  const isAttacker = (actor, tokenUuid) => attack.attackerTokenUuid && tokenUuid
    ? tokenUuid === attack.attackerTokenUuid
    : actor.uuid === attack.actorUuid;
  const ownedSelection = !user.isGM && !declared.length
    ? selected.filter(token => owned(token.actor) && visible(token) && !isAttacker(token.actor, token.uuid)) : [];
  if (ownedSelection.length > 1)
    throw new Error("Select one owned token to defend, then click Defend again.");
  const [controlledHero] = ownedSelection;
  const defender = controlledHero
    ? { actor:controlledHero.actor, tokenUuid:controlledHero.uuid }
    : selectedDefender(options);
  if (isAttacker(defender.actor, defender.tokenUuid)) throw new Error("The attacker is selected. Select the defending token, then click Defend again.");
  return defender;
}
