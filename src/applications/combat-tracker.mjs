import {requestCombat,combatSide,combatantVisible,liveEncounterState,canCancelParticipantTurn} from "../services/combat.mjs";
import {eligibleEncounterIds,encounterSideLabel} from "../rules/encounter.mjs";
import {openEncounterPanel,encounterGroups,endEncounter,resolveAmbush} from "./encounter.mjs";
import {finishCombatParticipant} from "../dialogs/turn-end.mjs";
import {chooseCombatParticipant} from "../dialogs/turn-choice.mjs";
/** Group the native rows without replacing their controls or changing turn rules. */
export function renderHOLCombatTracker(app,element){
 const combat=app.viewed;element.querySelector(".hol-encounter")?.remove();element.querySelector(".hol-encounter-end")?.remove();if(!combat)return;
 const section=document.createElement("section");section.className="hol-encounter";
 const button=(parent,label,action)=>{const b=document.createElement("button");b.type="button";b.textContent=label;b.addEventListener("click",async()=>{b.disabled=true;try{await action();}catch(error){ui.notifications.error(error.message);}finally{if(b.isConnected)b.disabled=false;}});parent.append(b);};
 button(section,"Open encounter",()=>openEncounterPanel(combat));
 const state=liveEncounterState(combat),current=combat.combatants.get(state?.current);
 if(!state){button(section,"Opening roll",()=>requestCombat(combat,"start"));if(game.user.isGM)button(section,"Ambush",()=>resolveAmbush(combat));}
 const eligible=eligibleEncounterIds(state);
 const round=document.createElement("small");round.textContent=`Round ${state?.round??1}${state?.startingSide?` · ${encounterSideLabel(state.nextSide)} act next`:""}`;section.append(round);
 const participants=combat.combatants.filter(c=>combatantVisible(c)).map(c=>({id:c.id,group:combatSide(c),combatant:c}));
 const groups=encounterGroups(participants);
 if(current){const label=document.createElement("strong");label.textContent=combatantVisible(current)?`${current.name}’s turn`:"Turn in progress";section.append(label);if(combatantVisible(current)&&(game.user.isGM||current.actor?.isOwner)){
   if(canCancelParticipantTurn(combat,state))button(section,"Cancel Turn",()=>requestCombat(combat,"cancel"));
   button(section,"Finish turn",()=>finishCombatParticipant(combat));
  }}
 else if(state) for(const group of groups){
  const choices=group.participants.filter(({combatant:c})=>eligible.has(c.id)&&(game.user.isGM||c.actor?.isOwner));if(!choices.length)continue;
  const box=document.createElement("div");box.className="hol-combat-choices";const label=document.createElement("strong");label.textContent=group.label;box.append(label);section.append(box);
  for(const {combatant:c}of choices)button(box,`Take Turn · ${c.name}`,()=>chooseCombatParticipant(combat,c.id));
 }
 const rows=new Map([...element.querySelectorAll(".combatant[data-combatant-id]")].map(row=>[row.dataset.combatantId,row]));
 for(const row of rows.values()){row.querySelector(".hol-turn-status")?.remove();row.classList.remove("hol-side-start");delete row.dataset.holSide;if(row.dataset.combatantId===state?.current||(state?.acted??[]).includes(row.dataset.combatantId)){const status=document.createElement("span");status.className="hol-turn-status";status.textContent=row.dataset.combatantId===state?.current?"Active":"✓ Acted";(row.querySelector(".token-name")??row).append(status);}}
 for(const group of groups){let first=true;for(const participant of group.participants){const row=rows.get(participant.id);if(!row)continue;row.parentElement.append(row);if(first){row.classList.add("hol-side-start");row.dataset.holSide=group.label;first=false;}}}
 element.prepend(section);
 if(game.user.isGM){const footer=document.createElement("div");footer.className="hol-encounter-end";button(footer,"End combat",()=>endEncounter(combat));element.append(footer);}
}

export function registerTrackerTokenRefresh() {
 Hooks.on("updateToken", (token, changes) => {
  const tracker = ui.combat;
  const combat = tracker?.viewed;
  if (!combat) return;
  const positionChanged = ["x", "y", "elevation"].some(key => Object.hasOwn(changes, key));
  if (positionChanged && combat.combatant?.token?.uuid === token.uuid)
   void tracker.render();
 });
}
