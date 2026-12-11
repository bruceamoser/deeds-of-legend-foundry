import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {selectTestUser} from './helpers/login.mjs';

const url=process.env.HOL_TEST_URL;
if(url!=='http://localhost:30025'||process.env.HOL_TEST_ALLOW_WRITES!=='1'||process.env.HOL_TEST_ISOLATED_WORLD!=='1'||process.env.HOL_NATIVE_RUNTIME_LEASE!=='gameplay'){
  throw Error('Requires explicit gameplay runtime lease and isolated http://localhost:30025 world.');
}
const portable=JSON.parse(await readFile('Build-Offs/revised/builds/wizard-level-3.hol.json','utf8'));
const browser=await chromium.launch();
const page=await browser.newPage();
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
try{
  await page.goto(url+'/join');
  await selectTestUser(page,process.env.HOL_TEST_USER??'Gamemaster');
  await page.locator('button[name=join]').click();
  await page.waitForFunction(()=>game.ready && game.world.id==='hol-native-325' && game.release.build===370);
  const torch=await page.evaluate(async portable=>{
    const ID='heroes-of-legend';
    const saved=globalThis.__holOffSceneTorch={messages:[],tracking:game.settings.get(ID,'trackConsumable-lighting')};
    saved.hook=Hooks.on('createChatMessage',message=>saved.messages.push(message.id));
    await game.settings.set(ID,'trackConsumable-lighting',true);
    const hero=await Actor.create({name:'Off-scene torch probe',type:'character'});
    saved.actorId=hero.id;
    portable.draft.name=hero.name;
    await hero.importFromJSON(JSON.stringify(portable));
    const scene=await Scene.create({name:'Off-scene torch probe',width:1000,height:1000,
      grid:{type:1,size:100,distance:2},tokens:[{name:hero.name,actorId:hero.id,actorLink:false,x:100,y:100}]});
    saved.sceneId=scene.id;
    const token=scene.tokens.find(token=>token.actorId===hero.id);
    if(canvas.scene?.id===scene.id || !token?.actor?.isToken)throw Error('Expected an unlinked Actor on an inactive scene.');
    const catalogs=await(await import('/systems/heroes-of-legend/services/catalog.mjs')).loadCatalogs();
    const record=catalogs.inventory.equipment.find(record=>record.id==='item-lighting-bundle');
    const {equipmentItemSource}=await import('/systems/heroes-of-legend/rules/item-construction.mjs');
    const source=equipmentItemSource(record,{sourceCommit:catalogs.commit,quantity:1,inventoryDie:20,carried:true});
    const items=await token.actor.createEmbeddedDocuments('Item',[source]);
    const item=items.find(item=>item.system.catalogId===record.id);
    const {coordinateNativeGameplay}=await import('/systems/heroes-of-legend/services/native-workshop-coordinator.mjs');
    await coordinateNativeGameplay(token.actor,{kind:'torch-toggle',operationId:foundry.utils.randomID(),
      payload:{itemId:item.id,command:'light',tokenUuid:token.uuid}});
    const {bright,dim}=token.light;
    return {sceneId:scene.id,tokenId:token.id,itemId:item.id,bright,dim};
  },portable);
  assert.equal(torch.bright,6);
  assert.equal(torch.dim,20);
  await page.evaluate(()=>game.time.advance(3600));
  await page.waitForFunction(({sceneId,tokenId,itemId})=>game.scenes.get(sceneId).tokens.get(tokenId).actor
    .items.get(itemId).getFlag('heroes-of-legend','torch')?.checkIndex===1,torch);
  await page.evaluate(async ({sceneId,tokenId,itemId})=>{
    const token=game.scenes.get(sceneId).tokens.get(tokenId),item=token.actor.items.get(itemId);
    const ID='heroes-of-legend',items=token.delta.toObject().items;
    const current=item.toObject();
    const writeTorch=lit=>token.delta.update({items:items.map(source=>source._id===itemId
      ? {...current,flags:{...current.flags,[ID]:{...current.flags[ID],torch:{...current.flags[ID].torch,lit}}}}
      : source)});
    await writeTorch(false);
    await writeTorch(true);
    if(!token.actor.items.get(itemId).getFlag(ID,'torch').lit)throw Error('ActorDelta did not relight the bundle.');
  },torch);
  await page.evaluate(()=>game.time.advance(3600));
  await page.waitForFunction(({sceneId,tokenId,itemId})=>game.scenes.get(sceneId).tokens.get(tokenId).actor
    .items.get(itemId).getFlag('heroes-of-legend','torch')?.checkIndex===2,torch);
  await page.evaluate(({sceneId,tokenId,itemId})=>game.scenes.get(sceneId).tokens.get(tokenId).actor.items.get(itemId).delete(),torch);
  await page.waitForFunction(({sceneId,tokenId})=>{
    const token=game.scenes.get(sceneId).tokens.get(tokenId);
    return token.light.bright===0 && token.light.dim===0 && !token.getFlag('heroes-of-legend','torchItem');
  },torch);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({bright:torch.bright,dim:torch.dim,hourlyChecks:2,restoredAfterDeletion:true}));
}finally{
  try{
    const cleanup=await page.evaluate(async()=>{
      const saved=globalThis.__holOffSceneTorch,errors=[];
      if(!saved)return errors;
      const attempt=async operation=>{try{await operation();}catch(error){errors.push(error.message);}};
      if(saved.hook)Hooks.off('createChatMessage',saved.hook);
      await attempt(()=>game.settings.set('heroes-of-legend','trackConsumable-lighting',saved.tracking));
      await attempt(()=>game.scenes.get(saved.sceneId)?.delete());
      await attempt(()=>game.actors.get(saved.actorId)?.delete());
      if(saved.messages.length)await attempt(()=>ChatMessage.deleteDocuments(saved.messages));
      return errors;
    });
    assert.deepEqual(cleanup,[]);
  }finally{await browser.close();}
}
