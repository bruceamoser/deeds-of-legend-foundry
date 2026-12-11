import {coordinateNativeGameplay,registerNativeGameplayHandler} from "./native-workshop-coordinator.mjs";
import {assertCurrentGameplayActor} from "../rules/current-character.mjs";
import {nativeItemForWorkshopInstance} from "../rules/native-item-identity.mjs";
import {consumableType,torchClock,torchLight,TORCH_CHECK_SECONDS} from '../rules/consumables.mjs';
import {tracksConsumable} from './consumables.mjs';
import {assertSupplyActionAvailable} from './inventory.mjs';
import {enqueueCharacterOperation} from './authority.mjs';
const ID='heroes-of-legend';
const stateOf=item=>item?.getFlag(ID,'torch') ?? {};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function executor() {
  const relay=game.settings.get(ID,'actionRelay');
  return game.user.isGM && relay?.userId===game.user.id && relay?.clientId===game.socket.id;
}
function lightingItem(actor,instance) {
  const item=nativeItemForWorkshopInstance(actor,instance);return item?.type==='equipment'?item:null;
}
export function torchItemActions(actor,item) {
  const owned=lightingItem(actor,item.instanceId??item.id);
  if(owned?.system.catalogId!=='item-lighting-bundle')return [];
  const state=stateOf(owned);
  return [{action:'torch-toggle',label:state.pendingCheck?'Resolve torch check':state.lit?'Extinguish torch':'Light torch',
    lit:Boolean(state.lit),pendingCheck:Boolean(state.pendingCheck),
    disabled:!actor.testUserPermission(game.user,'OWNER'),title:state.pendingCheck?'Check the supply die before continuing.':'Maneuver · bright 3 squares · dim 10 squares'}];
}
function representsActor(token,actor) {
  return token?.actor?.uuid===actor.uuid || (!actor.isToken && token?.baseActor?.uuid===actor.uuid);
}
function chooseToken(actor) {
  const active=actor.getActiveTokens(false,true).filter(token=>representsActor(token,actor));
  const selected=(canvas?.tokens?.controlled??[]).map(token=>token.document).filter(token=>active.includes(token));
  const available=selected.length ? selected : active.filter(token=>game.user.isGM || !token.hidden);
  if(available.length!==1)throw new Error('Place this character’s token on your current scene and select exactly one token to carry the torch.');
  return available[0];
}
export async function requestTorchToggle(actor,instance) {
  assertCurrentGameplayActor(actor);
  if(actor.pack || !actor.testUserPermission(game.user,'OWNER'))throw new Error('You must own this character to use its torch.');
  const item=lightingItem(actor,instance);
  if(item?.system.catalogId!=='item-lighting-bundle')throw new Error('Choose an owned lighting bundle.');
  const state=stateOf(item);
  let command=state.lit?'extinguish':'light';
  if(state.pendingCheck) {
    const confirmed=await foundry.applications.api.DialogV2.confirm({window:{title:'Resolve interrupted torch check'},content:'<p>This hourly check was interrupted. Check chat and set the lighting bundle’s supply die to the correct result before continuing. Continuing records that hour as handled; it does not roll again.</p>',yes:{label:'I have checked the supply die'}});
    if(!confirmed)return;
    command='reconcile';
  }
  const token=command==='light'?chooseToken(actor):null;
  return coordinateNativeGameplay(actor,{kind:'torch-toggle',operationId:foundry.utils.randomID(),payload:{itemId:item.id,command,tokenUuid:token?.uuid??null}});
}
async function restoreLight(item,{deleted=false}={}) {
  const state=stateOf(item);
  for(const light of state.lights??[]) {
    const token=await fromUuid(light.uuid);
    if(!token)continue;
    if(token.getFlag(ID,'torchItem')!==item.uuid)continue;
    // A DA or another light effect may have changed this token since ignition.
    const current=token.toObject().light;
    const updates={[`flags.${ID}.torchItem`]:new foundry.data.operators.ForcedDeletion()};
    if(same(current,light.applied))updates.light=light.before;
    await token.update(updates);
  }
  if(deleted)return;
  const fresh=stateOf(item);
  const changes={[`flags.${ID}.torch`]:{...fresh,lit:false,pendingLight:false,lights:[],lastWorldTime:game.time.worldTime}};
  if(item.system.held && item.system.hands===1 && fresh.priorArrangement)Object.assign(changes,{
    'system.held':fresh.priorArrangement.held,'system.hands':fresh.priorArrangement.hands,
  });
  await item.update(changes);
}
async function ignite(actor,item,token,author) {
  if(stateOf(item).lit)return;
  assertSupplyActionAvailable(actor);
  if(!item.system.quantity || !item.system.carried)throw new Error('Carry the lighting bundle before lighting a torch.');
  if(tracksConsumable(item) && !item.system.inventoryDie)throw new Error('The lighting bundle is depleted.');
  if(!representsActor(token,actor) || !token.actor?.testUserPermission(author,'OWNER') || (token.hidden && !author.isGM))throw new Error('Choose an owned token for this character.');
  if(token.getFlag(ID,'torchItem') && token.getFlag(ID,'torchItem')!==item.uuid)throw new Error('Extinguish the torch already lighting this token first.');
  const before=token.toObject().light;
  const proposed=torchLight(before,token.parent.grid.distance);
  // Cleaning through the public document clone gives the exact persisted LightData shape.
  const applied=token.clone({light:proposed},{keepId:true}).toObject().light;
  const state={...stateOf(item),lit:true,pendingLight:true,lastWorldTime:game.time.worldTime,
    elapsedSeconds:stateOf(item).elapsedSeconds??0,checkIndex:stateOf(item).checkIndex??0,
    priorArrangement:null,lights:[{uuid:token.uuid,before,applied}]};
  await item.update({[`flags.${ID}.torch`]:state});
  await token.update({light:applied,[`flags.${ID}.torchItem`]:item.uuid});
  await item.update({[`flags.${ID}.torch.pendingLight`]:false});
}
export function tickTorch(actor,item,now=game.time.worldTime) {
  return coordinateNativeGameplay(actor,{kind:'torch-tick',operationId:foundry.utils.randomID(),payload:{itemId:item.id,now}});
}
async function tickTorchInternal(actor,item,now,context) {
  let state=stateOf(item);
  if(!state.lit)return;
  if(state.pendingLight)throw new Error(`${item.name}: torch lighting was interrupted. Extinguish it and light it again.`);
  // A supply result can commit before its chat/follow-up acknowledgement fails.
  // Finish that exact operation before depletion cleanup; never roll it again.
  if(state.pendingCheck && actor.getFlag(ID,'supplyActions')?.[state.pendingCheck]) {
    const result=await context.executeNested('supply',{itemId:item.id,label:'One hour of torch use',options:{operationId:state.pendingCheck}});
    state=stateOf(item);
    await item.update({[`flags.${ID}.torch`]:{...state,pendingCheck:null,checkIndex:(state.checkIndex??0)+1,elapsedSeconds:Math.max(0,state.elapsedSeconds-TORCH_CHECK_SECONDS)}});
    state=stateOf(item);
    if(result.after===0 && result.tracked!==false)return restoreLight(item);
  }
  if(!item.system.carried || !item.system.quantity || (tracksConsumable(item)&&!item.system.inventoryDie))return restoreLight(item);
  const clock=torchClock(state,Math.max(now,state.lastWorldTime??now),tracksConsumable(item));
  const {checksDue,...saved}=clock;
  await item.update({[`flags.${ID}.torch`]:saved});
  for(let index=0;index<checksDue;index++) {
    state=stateOf(item);
    const operationId=state.pendingCheck??`torch-${item.id}-${(state.checkIndex??0)+1}`;
    if(state.pendingCheck && !actor.getFlag(ID,'supplyActions')?.[operationId])throw new Error(`${item.name}: resolve the interrupted hourly supply check before continuing.`);
    if(!state.pendingCheck)assertSupplyActionAvailable(actor);
    if(!state.pendingCheck)await item.update({[`flags.${ID}.torch.pendingCheck`]:operationId});
    const result=await context.executeNested('supply',{itemId:item.id,label:'One hour of torch use',options:{operationId}});
    state=stateOf(item);
    await item.update({[`flags.${ID}.torch`]:{...state,pendingCheck:null,checkIndex:(state.checkIndex??0)+1,elapsedSeconds:Math.max(0,state.elapsedSeconds-TORCH_CHECK_SECONDS)}});
    if(result.after===0 && result.tracked!==false){await restoreLight(item);break;}
  }
}
registerNativeGameplayHandler('torch-toggle',async(actor,request,context)=>{
  assertCurrentGameplayActor(actor);
  if(!actor.testUserPermission(context.author,'OWNER'))throw new Error('Only this character’s owner can use its lighting bundle.');
  const item=actor.items.get(request.itemId);
  if(item?.system.catalogId!=='item-lighting-bundle')throw new Error('The lighting bundle is unavailable.');
  if(request.command==='light')await ignite(actor,item,await fromUuid(request.tokenUuid),context.author);
  else if(request.command==='extinguish'){try{if(!stateOf(item).pendingLight)await tickTorchInternal(actor,item,game.time.worldTime,context);}finally{await restoreLight(item);}}
  else if(request.command==='reconcile') {
    const state=stateOf(item);if(!state.pendingCheck)throw new Error('There is no interrupted torch check.');
    await item.update({[`flags.${ID}.torch`]:{...state,pendingCheck:null,checkIndex:(state.checkIndex??0)+1,elapsedSeconds:Math.max(0,state.elapsedSeconds-TORCH_CHECK_SECONDS)}});
    await tickTorchInternal(actor,item,game.time.worldTime,context);
  }else throw new Error('Unknown torch action.');
  const result={itemId:item.id,lit:stateOf(item).lit};await context.write({},result);return result;
});
registerNativeGameplayHandler('torch-tick',async(actor,{itemId,now},context)=>{
  assertCurrentGameplayActor(actor);
  const item=actor.items.get(itemId);if(item?.system.catalogId!=='item-lighting-bundle')throw new Error('The lighting bundle is unavailable.');
  await tickTorchInternal(actor,item,now,context);
  const result={itemId,lit:stateOf(item).lit};await context.write({},result);return result;
});
// Each GM keeps an index so a new relay can resume from persisted torch flags.
const litTorches=new Map();
const actorScope=actor=>actor.token?.uuid??actor.uuid;
function isLitTorch(actor,item) {
  const state=stateOf(item);
  if(item?.system.catalogId!=='item-lighting-bundle' || !state.lit)return false;
  const token=actor.token;
  if(!token)return true;
  // An unlinked Actor can inherit a world Actor's flags without owning the burn clock.
  if(!state.lights?.some(light=>light.uuid===token.uuid))return false;
  const owner=token.getFlag(ID,'torchItem');
  if(owner)return owner===item.uuid;
  const baseItem=token.baseActor?.items.get(item.id);
  return !same(state,stateOf(baseItem));
}
function indexItem(actor,item) {
  if(!actor?.uuid || actor.pack)return;
  const scope=actorScope(actor);
  let entry=litTorches.get(scope);
  if(isLitTorch(actor,item)) {
    if(!entry)litTorches.set(scope,entry={actor,items:new Set()});
    entry.items.add(item.id);
  }else if(entry) {
    entry.items.delete(item.id);
    if(!entry.items.size)litTorches.delete(scope);
  }
}
function indexActor(actor) {
  if(!actor?.uuid || actor.pack)return;
  litTorches.delete(actorScope(actor));
  for(const item of actor.items)indexItem(actor,item);
}
function indexToken(token) {
  litTorches.delete(token.uuid);
  if(!token.actorLink)indexActor(token.actor);
}
function* trackedTorches() {
  for(const [scope,{actor:previous,items}] of litTorches) {
    const actor=previous.token ? previous.token.actor : previous;
    if(!actor || actorScope(actor)!==scope)continue;
    for(const id of items) {
      const item=actor.items.get(id);
      if(isLitTorch(actor,item))yield {actor,item};
    }
  }
}
let scheduled=false, rerun=false, rewindFrom=null;
function scheduleTicks() {
  if(!executor())return;
  if(scheduled){rerun=true;return;}
  scheduled=true;
  void (async()=>{
    const rewind=rewindFrom;rewindFrom=null;
    for(const {actor,item} of [...trackedTorches()]) {
      if(!executor())break;
      const state=stateOf(item), tracked=tracksConsumable(item);
      const now=Math.max(game.time.worldTime,rewind??game.time.worldTime);
      // The last timestamp already records the start of the partial hour.
      // Do not create a ChatMessage and Actor receipt every six-second round.
      if(rewind===null && !state.pendingLight && !state.pendingCheck && item.system.carried && item.system.quantity &&
          (!tracked || item.system.inventoryDie) && !torchClock(state,now,tracked).checksDue)continue;
      try{await tickTorch(actor,item,now);}catch(error){ui.notifications.warn(error.message);}
    }
  })().finally(()=>{scheduled=false;if(rerun){rerun=false;scheduleTicks();}});
}
export function registerTorches() {
  Hooks.on('updateWorldTime',(now,delta)=>{
    if(!executor())return;
    if(delta<0)rewindFrom=Math.max(rewindFrom??-Infinity,now-delta);
    scheduleTicks();
  });
  Hooks.on('updateSetting',setting=>{if(setting.key===`${ID}.actionRelay`)scheduleTicks();});
  Hooks.on('holConsumableTrackingChanged',type=>{
    if(!executor())return;
    void enqueueCharacterOperation(async()=>{for(const {item} of [...trackedTorches()])if(executor()&&(!type||type===consumableType(item))){
      const state=stateOf(item),now=game.time.worldTime;
      const clock=torchClock(state,Math.max(now,state.lastWorldTime??now),!tracksConsumable(item));
      await item.update({[`flags.${ID}.torch.lastWorldTime`]:clock.lastWorldTime,[`flags.${ID}.torch.elapsedSeconds`]:clock.elapsedSeconds});
    }});
  });
  const itemActor=item=>item.actor??item.parent?.parent?.actor;
  Hooks.on('createItem',item=>{if(game.user.isGM)indexItem(itemActor(item),item);});
  Hooks.on('updateItem',(item,changes)=>{
    if(!game.user.isGM)return;
    const actor=itemActor(item);
    const current=actor?.items.get(item.id)??item;
    indexItem(actor,current);
    if(actor && isLitTorch(actor,current) && changes.system &&
        (!current.system.carried || !current.system.quantity || (tracksConsumable(current)&&!current.system.inventoryDie)))scheduleTicks();
  });
  Hooks.on('deleteItem',item=>{
    if(!game.user.isGM)return;
    const actor=itemActor(item);
    const scope=actor && actorScope(actor);
    const entry=litTorches.get(scope);
    if(entry?.items.delete(item.id) && !entry.items.size)litTorches.delete(scope);
    if(executor() && actor && isLitTorch(actor,item)) {
      void enqueueCharacterOperation(()=>restoreLight(item,{deleted:true})).catch(error=>ui.notifications.warn(error.message));
    }
  });
  Hooks.on('createActor',actor=>{if(game.user.isGM)indexActor(actor);});
  Hooks.on('updateActor',(actor,changes)=>{if(game.user.isGM && changes.items)indexActor(actor);});
  Hooks.on('deleteActor',actor=>{
    if(!game.user.isGM)return;
    litTorches.delete(actorScope(actor));
    for(const [scope,entry] of litTorches)if(entry.actor.token?.actorId===actor.id)litTorches.delete(scope);
  });
  Hooks.on('createToken',token=>{if(game.user.isGM)indexToken(token);});
  Hooks.on('updateToken',(token,changes)=>{
    if(game.user.isGM && ('actorId' in changes || 'actorLink' in changes || changes.delta?.items))indexToken(token);
  });
  Hooks.on('deleteToken',token=>litTorches.delete(token.uuid));
  Hooks.on('createScene',scene=>{if(game.user.isGM)for(const token of scene.tokens)indexToken(token);});
  Hooks.on('deleteScene',scene=>{for(const token of scene.tokens)litTorches.delete(token.uuid);});
  Hooks.once('ready',()=>{
    if(!game.user.isGM)return;
    for(const actor of game.actors)indexActor(actor);
    for(const scene of game.scenes??[])for(const token of scene.tokens)indexToken(token);
    scheduleTicks();
  });
}
