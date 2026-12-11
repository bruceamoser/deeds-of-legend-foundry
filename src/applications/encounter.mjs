import {requestCombat,combatSide,combatantVisible,liveEncounterState,canCancelParticipantTurn} from "../services/combat.mjs";
import {eligibleEncounterIds,encounterSideLabel,oppositeEncounterSide} from "../rules/encounter.mjs";
import { chooseCombatParticipant } from "../dialogs/turn-choice.mjs";
import { finishCombatParticipant } from "../dialogs/turn-end.mjs";
const ID="heroes-of-legend";
export class EncounterPanel extends foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.api.ApplicationV2){
 constructor(combat){
  super();this.combat=combat;
  const refresh=()=>{if(this.rendered)void this.render();};
  // Combatant document hooks run before the Combat's descendant callback, but
  // rendering is queued and reads the current Combatant collection.
  this.hooks=[
   ["updateCombat",Hooks.on("updateCombat",document=>{if(document.id===combat.id)refresh();})],
   ...["createCombatant","updateCombatant","deleteCombatant"].map(name=>
    [name,Hooks.on(name,participant=>{if(participant.parent?.id===combat.id)refresh();})]),
   ["updateToken",Hooks.on("updateToken",(token, changes)=>{
    if(combat.combatant?.token?.uuid===token.uuid&&["x","y","elevation"].some(key=>Object.hasOwn(changes,key)))refresh();
   })],
   ["deleteCombat",Hooks.on("deleteCombat",document=>{if(document.id===combat.id)void this.close();})],
  ];
 }
 static DEFAULT_OPTIONS={classes:[ID,"hol-encounter-panel"],window:{title:"Encounter",resizable:true},position:{width:372,height:"auto"},actions:{opening:EncounterPanel.opening,ambush:EncounterPanel.ambush,choose:EncounterPanel.choose,cancel:EncounterPanel.cancel,finish:EncounterPanel.finish,actor:EncounterPanel.actor,end:EncounterPanel.end,side:EncounterPanel.side}};
 static PARTS={main:{template:`systems/${ID}/templates/encounter.hbs`,scrollable:[".hol-tool-content"]}};
 async _onClose(options){for(const [name,id]of this.hooks)Hooks.off(name,id);return super._onClose(options);}
 async _prepareContext(){
  const state=liveEncounterState(this.combat),current=this.combat.combatants.get(state?.current);
  const eligible=eligibleEncounterIds(state);
  const participants=this.combat.combatants.filter(c=>combatantVisible(c)).map(c=>{
   const group=combatSide(c), destination=oppositeEncounterSide(group);
   const active=state?.current===c.id;
   const acted=(state?.acted??[]).includes(c.id);
   return {id:c.id,name:c.name,img:c.img??c.actor?.img,group,active,acted,destination,
    canChoose:!current&&eligible.has(c.id)&&(game.user.isGM||c.actor?.isOwner),
    moveLabel:`Move ${c.name} to ${encounterSideLabel(destination)}`,
    moveIcon:destination==="players"?"fa-shield-halved":"fa-skull"};
  });
  const canFinish=Boolean(combatantVisible(current)&&(game.user.isGM||current.actor?.isOwner));
  return {canOpen:!state,canAmbush:!state&&game.user.isGM,opening:state?.opening?.ambushSide?"Ambush":state?.opening?`Opening ${state.opening.total}`:"",
   startingSide:state?.startingSide?`${encounterSideLabel(state.startingSide)} start each round`:"",
   groups:encounterGroups(participants),participants,canEnd:game.user.isGM,canSetSide:game.user.isGM,round:state?.round??1,
   currentName:current?(combatantVisible(current)?`${current.name}’s turn`:"Turn in progress")
    :state?.startingSide?`${encounterSideLabel(state.nextSide)} act next`:state?"Take a turn":"Resolve the opening",
   canFinish,canCancel:canFinish&&canCancelParticipantTurn(this.combat,state)};
 }
 async run(action){try{await action();}catch(error){ui.notifications.error(error.message);}}
 static async opening(){await this.run(()=>requestCombat(this.combat,"start"));}
 static async ambush(){await this.run(()=>resolveAmbush(this.combat));}
 static async choose(event,target){await this.run(()=>chooseCombatParticipant(this.combat,target.dataset.id));}
 static async cancel(){await this.run(()=>requestCombat(this.combat,"cancel"));}
 static async finish(){await this.run(()=>finishCombatParticipant(this.combat));}
 static async end(){await this.run(()=>endEncounter(this.combat));}
 static async side(event,target){
  await this.run(async()=>{
   if(!game.user.isGM)throw new Error("Only the DA can assign encounter sides.");
   const participant=this.combat.combatants.get(target.dataset.id);
   if(!participant)throw new Error("That participant has left the encounter.");
   if(liveEncounterState(this.combat)?.current===participant.id)
    throw new Error("End or cancel the current turn before moving its participant.");
   const destination=target.dataset.side;
   if(destination===oppositeEncounterSide(combatSide(participant)))
    await participant.setFlag(ID,"side",destination);
  });
 }
 static async actor(event,target){const participant=this.combat.combatants.get(target.dataset.id);if(combatantVisible(participant)&&participant.actor?.testUserPermission(game.user,"LIMITED"))await participant.actor.sheet.render({force:true});}
}
export async function openEncounterPanel(combat){const existing=[...foundry.applications.instances.values()].find(app=>app instanceof EncounterPanel&&app.combat.id===combat.id);return (existing??new EncounterPanel(combat)).render({force:true});}

export function encounterGroups(participants){
 return ["players","opposition"].map(id=>({id,label:encounterSideLabel(id),participants:participants.filter(p=>p.group===id)})).filter(group=>group.participants.length);
}
export async function endEncounter(combat){if(!game.user.isGM)throw new Error("Only the DA can end combat.");return combat.endCombat();}

export async function resolveAmbush(combat) {
 if(!game.user.isGM)throw new Error("Only the DA can designate an ambush.");
 const result=await foundry.applications.api.DialogV2.wait({window:{title:"Resolve an ambush"},content:'<p>The DA decides whether either side caught the other unaware. The starting side opens every round. Alternate sides from the first turn.</p><p>If Shared Vigil warned the group before the attack, use the normal opening roll. Its defense reroll and Hunt at the Crossroads retain their printed rules.</p>',buttons:[{action:"players",label:"Allies start"},{action:"opposition",label:"Enemies start"},{action:"opening",label:"Roll initiative"}],rejectClose:false});
 if(result==="opening")return requestCombat(combat,"start");
 if(["players","opposition"].includes(result))return requestCombat(combat,"ambush",{side:result});
}
