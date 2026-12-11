import {summonState} from "../rules/summon-profile.mjs";
import {summonTurnKey, recordSummonCommand, expireUncommandedSummon} from "../rules/summon-lifecycle.mjs";
import {createActionMessage, shouldProcessRequest, enqueueCharacterOperation, writeAuthorityDocument} from "./authority.mjs";
const ID = "heroes-of-legend";
export const summonDocument = actor => actor?.isToken && actor.token && !actor.token.actorLink ? actor.token : actor;
export async function requestSummonCommand(actor) {
  const combat = game.combat, state = combat?.getFlag(ID, "encounter"), profile = summonState(actor);
  if (!state || !profile?.record) throw new Error("Choose a summon and an encounter first.");
  if (!game.user.isGM && !actor.testUserPermission(game.user, "OWNER"))
    throw new Error("Use a summon you own.");
  if (profile.lifecycle?.expired) throw new Error("This summon disappeared. Explicitly summon it again before acting.");
  const lifecycle = profile.lifecycle;
  let participantId = lifecycle?.controllerParticipantId;
  if (!lifecycle) {
    const candidates = state.roster.filter(row => !row.withdrawn)
      .map(row => combat.combatants.get(row.id))
      .filter(participant => participant?.actor && participant.actor.uuid !== actor.uuid &&
        (game.user.isGM || participant.actor.testUserPermission(game.user, "OWNER")));
    if (!candidates.length) throw new Error("Add an available controller to the encounter first.");
    if (candidates.length === 1) participantId = candidates[0].id;
    else {
      const escape = foundry.utils.escapeHTML;
      const selection = await foundry.applications.api.DialogV2.input({
        window: {title:"Register summon"},
        content: `<label>Controller <select name="controller">${candidates.map(participant =>
          `<option value="${escape(participant.id)}">${escape(participant.name)}</option>`).join("")}</select></label>`,
        ok: {label:"Register summon"},
        rejectClose: false,
      });
      if (!selection) return;
      participantId = selection.controller;
    }
  }
  const controller = combat.combatants.get(participantId)?.actor;
  const registeredParticipant = combat.getFlag(ID, "encounter")?.roster.find(row => row.id === participantId && !row.withdrawn);
  if (!registeredParticipant || !controller ||
      (lifecycle && (controller.uuid !== lifecycle.controllerUuid || combat.uuid !== lifecycle.combatUuid)))
    throw new Error("The registered summon controller or encounter is unavailable.");
  if (!game.user.isGM && !controller.testUserPermission(game.user, "OWNER"))
    throw new Error("Own both the summon and its controller, or ask the DA.");
  return createActionMessage({
    content: lifecycle ? "Summon command." : "Register summon and initial free Main command.",
    flags: {[ID]:{summonCommand:{actorUuid:actor.uuid, controllerUuid:controller.uuid, controllerParticipantId:participantId,
      combatUuid:combat.uuid, register:!lifecycle}}},
  }, { shared:true, coordinated:true });
}

export function resolveSummonCommand(message) {
  return enqueueCharacterOperation(async () => {
    const request = message.getFlag(ID,"summonCommand");
    const actor = await fromUuid(request.actorUuid), combat = await fromUuid(request.combatUuid);
    const controller = combat?.combatants?.get(request.controllerParticipantId)?.actor;
    const profile = actor && summonState(actor);
    if (!actor || !controller || controller.uuid !== request.controllerUuid || controller.uuid === actor.uuid || !profile?.record)
      throw new Error("The summon or controller is unavailable.");
    for (const target of [actor, controller]) if (!message.author?.isGM && !target.testUserPermission(message.author,"OWNER"))
      throw new Error("Own both the summon and its controller, or ask the DA.");
    const state = combat.getFlag(ID,"encounter"), document = summonDocument(actor);
    const prior = profile.lifecycle?.receipts?.[message.id];
    if (!prior && !state?.roster.some(entry => entry.id === request.controllerParticipantId && !entry.withdrawn))
      throw new Error("The registered controller is unavailable in this encounter.");
    const turnKey = prior?.turnKey ?? summonTurnKey(combat.uuid,state,request.controllerParticipantId);
    const lifecycle = recordSummonCommand(profile.lifecycle,{...request, turnKey, operationId:message.id});
    if (lifecycle !== profile.lifecycle) await writeAuthorityDocument(document,{[`flags.${ID}.summon`]:{...profile,lifecycle}});
    return {status:"complete",replay:Boolean(prior)};
  },{requestId:message.id});
}
/** Called only inside the serialized authoritative Finish request. */
export async function settleSummonExpiry(combat, controller, state) {
  const turnKey = summonTurnKey(combat.uuid,state), seen = new Set();
  // Include off-scene tokens; a controller's summons need not join the roster.
  const actors = [...game.actors.contents, ...game.scenes.contents.flatMap(scene => scene.tokens.contents.map(token => token.actor).filter(Boolean))];
  for (const actor of actors) {
    const profile = summonState(actor), document = summonDocument(actor);
    if (!profile?.lifecycle || profile.lifecycle.combatUuid !== combat.uuid ||
        profile.lifecycle.controllerParticipantId !== state.current || seen.has(document.uuid)) continue;
    seen.add(document.uuid);
    const lifecycle = expireUncommandedSummon(profile.lifecycle,controller.uuid,turnKey);
    if (lifecycle !== profile.lifecycle) await writeAuthorityDocument(document,{[`flags.${ID}.summon`]:{...profile,lifecycle}});
    // A retry completes hiding if interrupted after writing the expiry receipt.
    if (lifecycle.expired && lifecycle.controllerUuid === controller.uuid) {
      const tokens = actor.isToken ? [actor.token] : game.scenes.contents.flatMap(scene => scene.tokens.contents.filter(token => token.actorLink && token.actorId === actor.id));
      for (const token of tokens) if (!token.hidden) await writeAuthorityDocument(token,{hidden:true});
    }
  }
}
export function registerSummonLifecycleRequests() {
  Hooks.on("createChatMessage",message=>{
    if (message.getFlag(ID,"summonCommand") && shouldProcessRequest(message)) resolveSummonCommand(message).catch(error=>ui.notifications.error(error.message));
  });
}
