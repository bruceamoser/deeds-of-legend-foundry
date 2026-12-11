import { assertSummonPresent, isSummon } from "../rules/summon-profile.mjs";
import { assertNoPendingActorPotion } from "./turn-lock.mjs";
import { renderMarkdown } from "../rules/authored-markdown.mjs";
import { printedCreatureDamageType } from "../rules/creature-actions.mjs";
import { creatureActionSignature, numericCreatureAction } from "../rules/numeric-creature-actions.mjs";
import { declareAction, continueAction, isHelpless } from "../rules/actions.mjs";
import { assertEditableCreature, creatureSpellReference } from "./creature-spells.mjs";
import { safeReferenceHTML } from "./reference-play.mjs";
import { actionConditions } from "./turn-budget.mjs";
import {
  createActionMessage,
  enqueueCharacterOperation,
  ensureAuthorityReady,
  isCreationAuthority,
  isCurrentActionRelay,
  shouldProcessRequest,
  writeAuthorityDocument,
} from "./authority.mjs";
const ID = "heroes-of-legend";
/** Explicit DA-selected NPC perspective, never inferred just from Actor type. */
export async function declareNpcMelee(actor, { blockable } = {}) {
  assertSummonPresent(actor);
  const suggestedDefenderTokenUuids = [...game.user.targets].map(
    (t) => t.document.uuid,
  );
  if (!game.user.isGM || actor.type !== "creature")
    throw new Error("The DA declares this NPC creature attack.");
  if (isSummon(actor)) throw new Error("Use the summon attack workflow for this creature.");
  if (blockable != null && typeof blockable !== "boolean")
    throw new Error("Invalid blockability hint.");
  const snapshot = {
    actorUuid: actor.uuid, attackerName: actor.name, title: "Basic Melee",
    perspective: "defender", resolution: "numeric", attributeKey: actor.system.basicMelee.defenseAttribute ?? "agility",
    threat: { boons: actor.system.threat.boons, banes: actor.system.threat.banes },
    damage: Object.fromEntries(["weak", "standard", "strong"].map(tier => [tier, actor.system.basicMelee[tier]])),
    damageType: "physical", suggestedDefenderTokenUuids,
    blockable: blockable ?? null, hasBlockableJudgment: typeof blockable === "boolean",
  };
  const content = await foundry.applications.handlebars.renderTemplate(
    "systems/heroes-of-legend/templates/attack-card.hbs", {...snapshot, portrait: actor.img});
  const message = await ChatMessage.create({content, speaker: ChatMessage.getSpeaker({actor}),
    flags: {[ID]: {attackCard: snapshot}}});
  return message;
}
/** Positive SP costs open a declaration before the DA resolves any interruption. */
export async function declareCreatureAction(actor, actionId) {
  assertSummonPresent(actor);
  if (!game.user.isGM || actor?.type !== "creature")
    throw new Error("The DA declares this creature action.");
  if (isSummon(actor)) throw new Error("Use the summon attack workflow for this creature.");
  const action = actor.system.actions.entries.find(
    (entry) => entry.id === actionId,
  );
  if (!action) throw new Error("This creature action is unavailable.");
  const spCost = action.spCost ?? 0;
  if (!Number.isSafeInteger(spCost) || spCost < 0) throw new Error("The creature action has an invalid SP cost.");
  if (spCost) {
    assertSpActor(actor);
    if (actor.system.sp.value < spCost) throw new Error(`This action requires ${spCost} SP.`);
    await ensureAuthorityReady({ shared: true, coordinated: true });
  }
  const catalogId = actor.getFlag(ID, "catalogId"), sourceCommit = actor.getFlag(ID, "sourceCommit");
  const numeric = numericCreatureAction(catalogId, sourceCommit, action);
  const encounters = game.combats.contents.filter((combat) =>
    combat.combatants.some(
      (participant) => participant.actor?.uuid === actor.uuid,
    ),
  );
  const reference = {
    ...(encounters.length === 1 ? { combatId: encounters[0].id } : {}),
    resolution: numeric ? "numeric" : "reference",
    damageType: printedCreatureDamageType(action.referenceMarkdown),
    ...(numeric ? { damage: numeric.damage, damageType: numeric.damageType,
      numericSource: {catalogId, sourceCommit, action: structuredClone(action)} } : {}),
    actorUuid: actor.uuid,
    attackerName: actor.name,
    actionId: action.id,
    ...(spCost ? { spCost } : {}),
    abilityId: action.abilityId ?? "",
    category: action.category,
    title: action.name,
    perspective: "defender",
    attributeKey: action.attributeKey,
    defenseSource: action.defenseSource,
    harmfulOnly: action.harmfulOnly,
    threat: {
      boons: actor.system.threat.boons,
      banes: actor.system.threat.banes,
    },
    outcomes: action.hasOutcomes ? structuredClone(action.outcomes) : null,
    effect: action.effect,
    referenceMarkdown: action.referenceMarkdown,
    suggestedDefenderTokenUuids: [...game.user.targets].map(
      (token) => token.document.uuid,
    ),
    source: actor.getFlag(ID, "source") ?? null,
    sourceCommit: actor.getFlag(ID, "sourceCommit") ?? null,
  };
  return postCreatureAction(actor, reference, creatureActionSignature(action));
}

/** The DA uses the printed spell rules and the creature's own reserve. */
export async function declareCreatureSpell(actor, itemId, selectedCost) {
  assertSpActor(actor);
  if (!game.user.isGM) throw new Error("The DA declares creature and NPC spells.");
  const spell = creatureSpellReference(actor.items.get(itemId));
  if (!spell) throw new Error("This spell is unavailable.");
  const spCost = selectedCost ?? (spell.costOptions.length === 1 ? spell.costOptions[0] : null);
  if (spell.costOptions.length ? !spell.costOptions.includes(spCost) : spCost !== null)
    throw new Error("Choose a listed SP cost for this spell.");
  if (isHelpless(actionConditions(actor)))
    throw new Error("The creature cannot cast a spell.");
  if (spCost > 0) {
    if (actor.system.sp.value < spCost) throw new Error(`This spell requires ${spCost} SP.`);
    await ensureAuthorityReady({ shared: true, coordinated: true });
  }
  const defense=(await import("./character-npc-attacks.mjs")).spellDefenseReference(actor.items.get(itemId).getFlag(ID,"spell"));
  return postCreatureAction(actor, {
    ...(spCost!==null && defense ? {...defense,threat:{boons:actor.system.threat?.boons??0,banes:actor.system.threat?.banes??0}} : {}),
    ...spell, spCost, actorUuid: actor.uuid, attackerName: actor.name,
    costLabel: spCost === null ? "Apply the printed spell costs and procedure." : `${spCost} SP`,
  }, JSON.stringify(spell));
}

async function postCreatureAction(actor, reference, signature) {
  const paidDeclaration = reference.spCost ? { reference, signature } : null;
  const content = await renderCreatureAction(reference, actor.img, paidDeclaration && "pending");
  return ChatMessage.create({
    content,
    speaker: ChatMessage.getSpeaker({ actor }),
    flags: {
      [ID]: paidDeclaration
        ? { paidCreatureAction: paidDeclaration }
        : creatureActionFlags(reference),
    },
  });
}

function creatureActionFlags(reference) {
  return {
    creatureAction: reference,
    ...(reference.attributeKey ? { attackCard: reference } : {}),
  };
}

function renderCreatureAction(reference, portrait, payment) {
  return foundry.applications.handlebars.renderTemplate(
    "systems/heroes-of-legend/templates/creature-action-card.hbs",
    {
      ...reference,
      automaticDamage: reference.resolution === "numeric" && !payment,
      awaitingPayment: payment === "pending",
      interrupted: payment === "interrupted",
      portrait,
      categoryLabel: reference.timing ?? (reference.spellItemId ? "Spell" : {
        main: "Main Action",
        maneuver: "Maneuver",
        reaction: "Reaction",
      }[reference.category]),
      referenceHTML: reference.spellItemId
        ? reference.description && safeReferenceHTML(reference.description)
        : renderMarkdown(reference.referenceMarkdown),
    },
  );
}

function assertSpActor(actor) {
  assertEditableCreature(actor);
  if (isSummon(actor)) throw new Error("Use the summon workflow for this creature.");
}

export async function settlePaidCreatureAction(messageId, interrupted = false) {
  return requestCreatureSpChange({ messageId, interrupted });
}

export async function editCreatureSp(actor, before, after) {
  assertSpActor(actor);
  return requestCreatureSpChange({ actorUuid: actor.uuid, before, after });
}

async function requestCreatureSpChange(request) {
  if (!game.user.isGM) throw new Error("The DA manages creature SP.");
  await ensureAuthorityReady({ shared: true, coordinated: true });
  if (isCurrentActionRelay())
    return enqueueCharacterOperation(() => applyCreatureSpChange(request));
  return createActionMessage({
    content: "",
    whisper: [...new Set([game.user.id, game.users.activeGM.id])],
    flags: { [ID]: { creatureSpRequest: request } },
  }, { shared: true, coordinated: true });
}

function requireCreatureSpRelay() {
  if (!isCurrentActionRelay()) throw new Error("The active DA changed. Retry this creature SP action.");
}

async function applyCreatureSpChange(request) {
  requireCreatureSpRelay();
  if (request.actorUuid) {
    const actor = await fromUuid(request.actorUuid);
    assertSpActor(actor);
    const { before, after } = request;
    if (!Number.isSafeInteger(after?.value) || !Number.isSafeInteger(after?.max) ||
        after.value < 0 || after.value > after.max)
      throw new Error("Current and maximum SP must be whole numbers, with current SP within the maximum.");
    const live = actor.system.sp;
    if (live.value === after.value && live.max === after.max) return;
    if (live.value !== before?.value || live.max !== before?.max)
      throw new Error("The reserve changed. Reopen the SP editor and review the current reserve.");
    requireCreatureSpRelay();
    return writeAuthorityDocument(actor, { "system.sp.value": after.value, "system.sp.max": after.max });
  }

  const message = game.messages.get(request.messageId);
  const declaration = message?.getFlag(ID, "paidCreatureAction");
  if (!message?.author?.isGM || !declaration || typeof request.interrupted !== "boolean")
    throw new Error("This paid creature declaration is unavailable.");
  if (message.getFlag(ID, "creatureAction") || message.getFlag(ID, "creatureActionInterrupted"))
    return message;

  const { reference } = declaration;
  const actor = await fromUuid(reference.actorUuid);
  const signature = JSON.stringify(declaration);
  const receipt = actor?.getFlag(ID, "creatureSpReceipts")?.[message.id];
  if (receipt && receipt !== signature) throw new Error("The settled creature declaration changed.");

  if (request.interrupted && !receipt) {
    const content = await renderCreatureAction(reference, actor?.img, "interrupted");
    requireCreatureSpRelay();
    return message.update({ content, [`flags.${ID}.creatureActionInterrupted`]: true });
  }

  const content = await renderCreatureAction(reference, actor?.img);
  if (!receipt) {
    assertSpActor(actor);
    const action = reference.spellItemId
      ? creatureSpellReference(actor.items.get(reference.spellItemId))
      : actor.system.actions.entries.find(entry => entry.id === reference.actionId);
    const cost = reference.spellItemId && action?.costOptions.includes(reference.spCost)
      ? reference.spCost
      : action?.spCost;
    const matches = reference.spellItemId
      ? JSON.stringify(action) === declaration.signature
      : action && creatureActionSignature(action) === declaration.signature &&
        (actor.getFlag(ID, "sourceCommit") ?? null) === reference.sourceCommit;
    if (!Number.isSafeInteger(cost) || cost <= 0 || cost !== reference.spCost || !matches)
      throw new Error("The creature action changed. Interrupt the declaration and declare it again.");
    if (isHelpless(actionConditions(actor)))
      throw new Error("The creature cannot act. Interrupt the declaration.");
    const current = actor.system.sp.value;
    if (current < cost) throw new Error(`This action requires ${cost} SP. The creature has ${current} SP.`);
    requireCreatureSpRelay();
    // The payment and its receipt commit together before the Defend card is enabled.
    await writeAuthorityDocument(actor, {
      "system.sp.value": current - cost,
      [`flags.${ID}.creatureSpReceipts.${message.id}`]: signature,
    });
  }

  const flags = creatureActionFlags(reference);
  return message.update({
    content,
    ...Object.fromEntries(Object.entries(flags).map(([key, value]) => [`flags.${ID}.${key}`, value])),
  });
}

function bindCreatureSpChat(message, element) {
  if (message.getFlag(ID, "creatureSpRequest")) {
    element.hidden = true;
    element.style.display = "none";
    return;
  }
  if (!game.user.isGM || !message.isContentVisible || !message.getFlag(ID, "paidCreatureAction")) return;
  const footer = element.querySelector("[data-creature-sp-controls]");
  if (!footer || footer.querySelector("[data-creature-sp-settle]")) return;
  for (const [choice, label] of [["pay", "Pay SP and resolve"], ["interrupt", "Interrupt action"]]) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.dataset.creatureSpSettle = choice;
    button.addEventListener("click", async () => {
      button.disabled = true;
      try { await settlePaidCreatureAction(message.id, choice === "interrupt"); }
      catch (error) { ui.notifications.error(error.message); }
      finally { button.disabled = false; }
    });
    footer.append(button);
  }
}

export function resolveNpcAttack(id) {
  return enqueueCharacterOperation(() => apply(id), { requestId: id });
}
async function apply(id) {
  const message = game.messages.get(id),
    request = message?.getFlag(ID, "npcAttackRequest");
  const combat = request && (await fromUuid(request.combatUuid));
  if (!message?.author?.isGM || combat?.documentName !== "Combat")
    throw new Error("Invalid DA attack declaration.");
  const receipt = combat.getFlag(ID, "operationReceipts")?.[id];
  let snapshot = combat.getFlag(ID, "attacks")?.[id];
  if (receipt?.applied) {
    if (
      receipt.authorId !== message.author.id ||
      receipt.request !== JSON.stringify(request) ||
      !snapshot
    )
      throw new Error("The settled attack request changed.");
  } else {
    if (
      combat.getFlag(ID, "pendingAbility") ||
      combat.getFlag(ID, "pendingPotion") ||
      combat.getFlag(ID, "pendingTurnPhase")
    )
      throw new Error("Resolve the pending encounter action first.");
    assertNoPendingActorPotion(combat);
    const actor = await fromUuid(request.actorUuid),
      state = combat.getFlag(ID, "encounter"),
      budget = state?.budgets?.[request.participantId];
    assertSummonPresent(actor);
    if (
      actor?.type !== "creature" ||
      combat.combatants.get(request.participantId)?.actor?.uuid !==
        actor.uuid ||
      request.revision !== state.revision ||
      !budget ||
      (request.blockable != null && typeof request.blockable !== "boolean")
    )
      throw new Error(
        "The creature's selected turn changed. Review the attack again.",
      );
    if (
      !Array.isArray(request.suggestedDefenderTokenUuids) ||
      new Set(request.suggestedDefenderTokenUuids).size !==
        request.suggestedDefenderTokenUuids.length ||
      request.suggestedDefenderTokenUuids.some(
        (uuid) =>
          typeof uuid !== "string" ||
          !/^Scene\.[^.]+\.Token\.[^.]+$/.test(uuid),
      )
    )
      throw new Error("Invalid suggested token identities.");
    const declared = declareAction(budget, {
      operationId: id,
      sourceId: "npc-basic-melee",
      category: "main",
      conditions: actionConditions(actor),
      ownTurn: state.current === request.participantId,
    });
    const next = structuredClone(state);
    next.budgets[request.participantId] = continueAction(
      declared,
      { hp: actor.system.health.value, items: {} },
      { operationId: id, capable: true },
    ).state;
    next.revision++;
    snapshot = {
      id,
      actorUuid: actor.uuid,
      attackerName: actor.name,
      guidance: declared.operations[id].audit?.exceptions.join(" ") ?? "",
      attributeKey: "agility",
      threat: {
        boons: actor.system.threat.boons,
        banes: actor.system.threat.banes,
      },
      damage: Object.fromEntries(
        ["weak", "standard", "strong"].map((key) => [
          key,
          actor.system.basicMelee[key],
        ]),
      ),
      suggestedDefenderTokenUuids: [...request.suggestedDefenderTokenUuids],
      blockable: request.blockable ?? null,
      hasBlockableJudgment: typeof request.blockable === "boolean",
      combatId: combat.id,
      perspective: "defender",
      title: "Basic Melee",
    };
    await writeAuthorityDocument(combat, {
      [`flags.${ID}.encounter`]: next,
      [`flags.${ID}.attacks.${id}`]: snapshot,
      [`flags.${ID}.operationReceipts.${id}`]: {
        applied: true,
        authorId: message.author.id,
        request: JSON.stringify(request),
        kind: "npc-attack",
      },
    });
  }
  const content = await foundry.applications.handlebars.renderTemplate(
    "systems/heroes-of-legend/templates/attack-card.hbs",
    {...snapshot, portrait: (await fromUuid(request.actorUuid))?.img},
  );
  await message.update({ content, [`flags.${ID}.attackCard`]: snapshot });
  return { status: "complete", replay: Boolean(receipt?.applied) };
}
export function registerCreatureSp() {
  Hooks.on("renderChatMessageHTML", bindCreatureSpChat);
  Hooks.on("createChatMessage", message => {
    const request = message.getFlag(ID, "creatureSpRequest");
    if (request && message.author?.isGM && shouldProcessRequest(message))
      enqueueCharacterOperation(() => applyCreatureSpChange(request), { requestId: message.id })
        .catch(error => ui.notifications.error(error.message));
  });
}

export function registerNpcAttacks() {
  Hooks.on("createChatMessage", (message) => {
    if (message.getFlag(ID, "npcAttackRequest") && isCreationAuthority())
      resolveNpcAttack(message.id).catch(async (error) => {
        ui.notifications.error(error.message);
        await message.update({
          content: `Attack needs attention: ${foundry.utils.escapeHTML(error.message)}`,
        });
      });
  });
}
