import {assertCurrentGameplayActor} from "../rules/current-character.mjs";
import {effectiveActorAttributeValue} from "../rules/effective-attributes.mjs";
import {coverRollSources} from "../rules/situational-adjustment.mjs";
import {assertSummonPresent, summonRecord} from "../rules/summon-profile.mjs";
import { validReferenceAttack } from "../rules/creature-actions.mjs";
import { numericCreatureAction } from "../rules/numeric-creature-actions.mjs";
import { ATTRIBUTES } from "../rules/character.mjs";
import { conditionRollSources } from "../rules/conditions.mjs";
import { defenderEvasionSources, targetEvasionSources, targetVisibleToRequester } from "../rules/player-attacks.mjs";
import { sourceRollPlan } from "../rules/roll-sources.mjs";
import { actorContributions } from "./conditions.mjs";
import { defenseBenefits } from "./benefits.mjs";
const ID = "heroes-of-legend";

export function incomingAttackContext(attackMessageId) {
  const message = game.messages.get(attackMessageId),
    incoming = message?.getFlag(ID, "attackCard");
  if (
    !message?.author?.isGM ||
    !message.isContentVisible ||
    !incoming ||
    incoming.perspective !== "defender"
  )
    throw new Error("The incoming attack is unavailable or changed.");
  const attack = structuredClone(incoming);
  const valid =
    attack.resolution === "reference"
      ? validReferenceAttack(attack)
      : ["weak", "standard", "strong"].every(
          (key) =>
            Number.isSafeInteger(attack.damage?.[key]) &&
            attack.damage[key] >= 0,
        );
  if (!valid) throw new Error("The incoming attack is unavailable or changed.");
  return attack;
}

/**
 * Applying defense damage requires the GM’s immutable incoming attack record
 * and receipt. Ordinary defense rolls remain available without an encounter.
 */
export function verifiedIncomingAttackContext(attackMessageId) {
  const attack = incomingAttackContext(attackMessageId);
  if (attack.resolution === "reference" || attack.numericSource) {
    const message = game.messages.get(attackMessageId),
      source = message?.getFlag(ID, "creatureAction"),
      actor = fromUuidSync(attack.actorUuid);
    if (
      (actor?.type !== "creature" && !(actor?.type === "character" && attack.characterNpcItemId && actor.getFlag(ID,"npc")?.enabled)) ||
      actor.uuid !== attack.actorUuid ||
      JSON.stringify(source) !== JSON.stringify(attack)
    )
      throw new Error("The incoming reference action could not be verified.");
    if (attack.numericSource) {
      const {catalogId, sourceCommit, action} = attack.numericSource;
      const numeric = numericCreatureAction(catalogId, sourceCommit, action);
      if (!numeric || attack.resolution !== "numeric" || attack.attributeKey !== action.attributeKey ||
          JSON.stringify(attack.damage) !== JSON.stringify(numeric.damage) || attack.damageType !== "physical")
        throw new Error("The incoming numeric creature action could not be verified.");
    }
    return attack;
  }
  if (!Object.hasOwn(attack, "blockable")) return attack;
  if (attack.blockable !== null && typeof attack.blockable !== "boolean")
    throw new Error("The DA's blockable judgment is invalid.");
  const combat =
      typeof attack.combatId === "string" && game.combats.get(attack.combatId),
    message = game.messages.get(attackMessageId),
    stored = combat?.getFlag(ID, "attacks")?.[attackMessageId],
    receipt = combat?.getFlag(ID, "operationReceipts")?.[attackMessageId];
  if (
    !combat ||
    !message ||
    !stored ||
    receipt?.applied !== true ||
    receipt.kind !== "npc-attack" ||
    JSON.stringify(stored) !== JSON.stringify(attack)
  )
    throw new Error("The incoming attack's DA judgment could not be verified.");
  return attack;
}
export function rollBasis(
  actor,
  attributeKey,
  mode = "attribute",
  attackMessageId = null,
  defenderTokenUuid = null,
  { actorTokenUuid = null, targetTokenUuid = null } = {},
) {
  assertCurrentGameplayActor(actor);
  assertSummonPresent(actor);
  if (!["attribute", "attack", "defense", "death"].includes(mode))
    throw new Error("Unsupported shared roll context.");
  if (
    !actor ||
    !fromUuidSync(actor.uuid) ||
    !ATTRIBUTES.includes(attributeKey) ||
    !actor.system.attributes?.[attributeKey]
  )
    throw new Error("Choose an available character and attribute.");
  // Rolling a defense is intentionally independent of ownership. This service
  // creates a ChatMessage only; it never mutates the defender's documents.
  if (mode !== "defense" && !actor.testUserPermission(game.user, "OWNER"))
    throw new Error(game.i18n.localize("HOL.NoPermission"));
  if(mode==='death')throw new Error('Use the current Workshop Fortitude death-roll control.');

  const contributions = actorContributions(actor).sort((a, b) =>
    a.id.localeCompare(b.id),
  );
  if (
    actor.system.health?.value === 0 &&
    !contributions.some((c) => c.key === "unconscious")
  )
    contributions.push({
      id: "health-zero",
      key: "unconscious",
      rating: 1,
      persistence: "binary",
      source: "Zero HP",
    });
  if (defenderTokenUuid) {
    const token = fromUuidSync(defenderTokenUuid);
    if (token?.documentName !== "Token" || token.actor?.uuid !== actor.uuid)
      throw new Error(
        "The selected defender token changed. Choose a defender again.",
      );
  }
  let actorToken = null,
    targetToken = null,
    targetActor = null,
    targetSelectionError = null,
    multipleAttackTargets = false;
  if (mode === "attack") {
    actorToken =
      typeof actorTokenUuid === "string"
        ? fromUuidSync(actorTokenUuid)
        : actor.token ?? (()=>{const tokens=(globalThis.canvas?.tokens?.controlled??[]).map(token=>token.document??token).filter(token=>token.actor?.uuid===actor.uuid);return tokens.length===1?tokens[0]:null;})();
    const selected = [...(game.user.targets ?? [])];
    targetToken = typeof targetTokenUuid === "string" ? fromUuidSync(targetTokenUuid)
      : selected.length === 1 ? selected[0].document ?? selected[0] : null;
    targetActor = targetToken?.actor;
    multipleAttackTargets = typeof targetTokenUuid !== "string" && selected.length > 1;
    if (targetToken?.documentName !== "Token" || !["character", "creature"].includes(targetActor?.type) ||
        !targetVisibleToRequester(targetToken, game.user)) {
      if (typeof targetTokenUuid === "string" || selected.length === 1)
        targetSelectionError = "The selected attack target is unavailable.";
      targetToken = null;
      targetActor = null;
    }
  }

  let incoming = null;
  if (attackMessageId) {
    incoming = incomingAttackContext(attackMessageId);
    if (mode !== "defense" || incoming.attributeKey !== attributeKey)
      throw new Error("The incoming attack is unavailable or changed.");
  }
  const summon = incoming && actor.type === "creature" ? summonRecord(actor) : null;
  const evasion = incoming && actor.type === "creature"
    ? defenderEvasionSources(
        summon ? summon.defenseModifier : actor.system.evasion,
        defenderTokenUuid ?? actor.uuid,
        Boolean(summon),
      )
    : [];
  return {
    attackMessageId,
    defenderTokenUuid,
    incoming,
    actorUuid: actor.uuid,
    ...(mode === "attack"
      ? {
          actorTokenUuid: actorToken?.uuid ?? null,
          targetTokenUuid: targetToken?.uuid ?? null,
          targetActorUuid: targetActor?.uuid ?? null,
          targetSelectionError,
          multipleAttackTargets,
          targetContributions: (targetActor ? actorContributions(targetActor) : []).sort((a, b) =>
            a.id.localeCompare(b.id),
          ),
          targetEvasion:
            targetActor?.type === "creature"
              ? structuredClone(targetActor.system.evasion)
              : null,
        }
      : {}),
    attributeKey,
    mode,
    attribute: actor.type === "character" ? effectiveActorAttributeValue(actor.system.attributes[attributeKey].base,actor,attributeKey) : actor.system.attributes[attributeKey].effective,
    contributions,
    ...(evasion.length ? { evasion } : {}),
    benefits: mode==='defense' ? defenseBenefits(actor,{incomingAttack:Boolean(incoming)}) : [],
  };
}
export function prepareRoll(basis, draft = {}) {
  const fears = [
    ...new Set(
      basis.contributions
        .filter((c) => c.key === "frightened")
        .map((c) => c.source),
    ),
  ];
  const perception = draft.perception ?? {};
  if (fears.some((source) => !["yes", "no"].includes(perception[source])))
    throw new Error("Choose whether each fear source is currently perceived.");
  const sources = [
    ...coverRollSources({mode: basis.mode, cover: draft.cover ?? "none"}),
    ...conditionRollSources(basis.contributions, {
      mode: basis.mode,
      perceivedSources: fears.filter((source) => perception[source] === "yes"),
      targetContributions: basis.targetContributions ?? [],
    }),
    ...basis.benefits,
    ...(basis.evasion ?? []),
  ];
  if (basis.mode === "attack")
    sources.push(
      ...targetEvasionSources(basis.targetEvasion, basis.targetTokenUuid),
    );
  if (basis.incoming)
    for (const [field, kind] of [
      ["boons", "boon"],
      ["banes", "bane"],
    ]) {
      const amount = basis.incoming.threat[field];
      if (!Number.isSafeInteger(amount) || amount < 0)
        throw new Error("Invalid incoming Threat.");
      if (amount)
        sources.push({
          id: `incoming-threat-${field}`,
          kind,
          amount,
          label: "Incoming Threat",
          automatic: true,
          sourceIds: [basis.attackMessageId],
        });
    }
  for (const [field, kind] of [
    ["boons", "boon"],
    ["banes", "bane"],
  ]) {
    const amount = Number(draft[field] ?? 0);
    if (!Number.isSafeInteger(amount) || amount < 0)
      throw new Error(
        "Situational modifiers must be nonnegative whole numbers.",
      );
    if (amount)
      sources.push({
        id: `situational-${field}`,
        kind,
        amount,
        label: draft[`${field}Label`] ?? `Situational ${field}`,
        automatic: false,
        sourceIds: [],
      });
  }
  return {
    ...sourceRollPlan(basis.attribute, sources),
    resolvedAttributeKey: basis.attributeKey,
  };
}
