import { attackTokenSnapshot } from "./defender-selection.mjs";
import { ATTRIBUTES } from "../rules/character.mjs";
import { basicAttackDamageProfile, nativeWeaponTrainingIds } from "../rules/weapon-training.mjs";
import { spellAttackOutcomes } from "../rules/attack-outcomes.mjs";
import { renderMarkdown } from "../rules/authored-markdown.mjs";
import { attackEquipmentOptions, attackEquipmentSnapshot } from "./attack-equipment.mjs";

const ID = "heroes-of-legend";
export const gmCharacterNpc = actor => actor?.type === "character" && actor.getFlag(ID,"npc")?.enabled === true && game.user.isGM;
export function printedDefenseKey(value) {
  const key = typeof value === "string" ? value.trim().toLowerCase() : null;
  return ATTRIBUTES.includes(key) ? key : null;
}
// Character cards print attacker outcomes. Bestiary cards already print defense
// outcomes and must never pass through this conversion.
export function npcDefenseReference(attribute, outcomes, effect = "") {
  const key = printedDefenseKey(attribute);
  if (!key) return null;
  const outcome = tier => outcomes?.[tier] || `Use the printed ${tier} attack outcome.`;
  return { perspective:"defender", resolution:"reference", attributeKey:key, defenseSource:key,
    threat:{boons:0,banes:0}, referenceMarkdown:effect, effect,
    outcomes:{weak:outcome("strong"),standard:outcome("standard"),strong:outcome("weak")} };
}
export function spellDefenseReference(record) {
  return npcDefenseReference(record?.defenseAttribute, spellAttackOutcomes(record), record?.effect);
}

async function post(actor,item,profile,categoryLabel,targeting) {
  if (!gmCharacterNpc(actor) || !actor.isOwner || actor.pack || !profile || item?.actor?.uuid !== actor.uuid)
    throw new Error("Choose a learned attack on an editable NPC character.");
  const source={...profile,title:item.name,attackerName:actor.name,actorUuid:actor.uuid,characterNpcItemId:item.id,
    ...targeting};
  const content=await foundry.applications.handlebars.renderTemplate("systems/heroes-of-legend/templates/creature-action-card.hbs",
    {...source,categoryLabel,portrait:actor.img,referenceHTML:renderMarkdown(profile.referenceMarkdown)});
  return ChatMessage.create({content,speaker:ChatMessage.getSpeaker({actor,token:targeting.attackerTokenUuid ? fromUuidSync(targeting.attackerTokenUuid) : undefined}),flags:{[ID]:{attackCard:source,creatureAction:source}}});
}

export async function postNpcSpell(actor,item,record,targeting = attackTokenSnapshot(actor)) {
  return post(actor,item,spellDefenseReference(record),"Spell",targeting);
}

export async function declareCharacterNpcWeapon(item,configuration,record,{weaponItemId,rangedWeaponItemId,targeting=attackTokenSnapshot(item.actor)}={}) {
  const actor=item.actor;
  if(!gmCharacterNpc(actor)||!item.isOwner||actor.pack)throw new Error("This NPC cannot declare an attack.");
  let choice=configuration.ranged?rangedWeaponItemId:weaponItemId;
  const options=attackEquipmentOptions(actor,configuration,choice);
  if(options.length>1&&!choice){
    const esc=foundry.utils.escapeHTML;
    const input=await foundry.applications.api.DialogV2.input({window:{title:item.name},
      content:'<label>Attack with<select name="weapon">'+options.map(o=>'<option value="'+esc(o.id)+'">'+esc(o.name)+'</option>').join('')+'</select></label>',
      ok:{label:"Declare attack"},rejectClose:false});
    if(!input)return true;
    choice=input.weapon;
    targeting=attackTokenSnapshot(actor);
  }
  const equipment=attackEquipmentSnapshot(actor,configuration,choice);
  const ammo=configuration.ranged?(await import("./ranged-ammunition.mjs")).rangedAmmunition(actor,choice??options.find(o=>o.selected)?.id):null;
  let outcomes=configuration.outcomes;
  if(configuration.weaponKind==="opportunity"){
    const dmg=basicAttackDamageProfile(nativeWeaponTrainingIds(actor),equipment.itemUuid?"ability-basic-melee":"ability-basic-unarmed");
    outcomes=Object.fromEntries(["weak","standard","strong"].map((tier,i)=>[tier,dmg[i]+" physical damage"]));
  }
  const attribute=record?.defenseAttribute??item.system.activity.defenseAttribute;
  const profile=npcDefenseReference(attribute,outcomes,configuration.effect);
  if(!profile)throw new Error("This attack has no single printed defense attribute. Resolve its printed procedure.");
  const operation=foundry.utils.randomID();
  const {prepareNativeBasicAttack}=await import("./abilities.mjs");
  const {completeNativeWorkshopOperation,interruptNativeWorkshopOperation}=await import("./native-workshop-coordinator.mjs");
  await prepareNativeBasicAttack(actor,item.id,operation,targeting.attackerTokenUuid);
  let message;
  try{message=await post(actor,item,profile,"Attack",targeting);}
  catch(error){await interruptNativeWorkshopOperation(actor,operation);throw error;}
  await completeNativeWorkshopOperation(actor,operation);
  if(ammo&&(await import("./consumables.mjs")).tracksConsumable(ammo.ammo)){
    try{await (await import("./inventory.mjs")).consumeOwnedSupply(actor,ammo.ammo,{operationId:message.id,label:ammo.ammo.name});}
    catch(error){ui.notifications.warn("Attack posted. Check ammunition: "+error.message);}
  }
  return true;
}

/** A GM may also use Workshop characters as PCs. Role belongs to the Actor. */
export function registerCharacterNpcRole() {
  Hooks.on("getActorContextOptions",(directory,options)=>{
    if(!game.user.isGM || directory.collection!==game.actors)return;
    const actorFor=row=>game.actors.get(row.dataset.entryId);
    for(const enabled of [true,false])options.push({
      name:enabled?"Use NPC attack rules":"Use player attack rules",
      icon:'<i class="fa-solid fa-dice"></i>',
      condition:row=>{
        const actor=actorFor(row);
        return actor?.type==="character" && actor.isOwner && gmCharacterNpc(actor)!==enabled;
      },
      callback:async row=>{
        const actor=actorFor(row);
        if(game.user.isGM && actor?.type==="character" && actor.isOwner)
          await actor.update({["flags."+ID+".npc.enabled"]:enabled});
      }
    });
  });
}
