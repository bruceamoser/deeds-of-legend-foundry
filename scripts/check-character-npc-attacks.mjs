import assert from "node:assert/strict";
import { chromium } from "playwright";
import { selectTestUser } from "./helpers/login.mjs";
const { HOL_TEST_URL:url, HOL_TEST_GM:gmName="Gamemaster" }=process.env;
if(!url||!["127.0.0.1","localhost"].includes(new URL(url).hostname)||process.env.HOL_TEST_ALLOW_WRITES!=="1"||process.env.HOL_TEST_ISOLATED_WORLD!=="1")
  throw new Error("Use a disposable localhost world with Svellheim 0.7 or later.");
const browser=await chromium.launch({args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
async function join(name){
 const page=await browser.newPage({viewport:{width:1500,height:1000}});
 await page.addInitScript(()=>localStorage.setItem("core.maxFPS","10"));
 await page.goto(new URL("/join",url).href);await selectTestUser(page,name);
 await page.locator("button[name=join]").click();await page.waitForFunction(()=>game.ready && canvas.ready);
 await page.evaluate(()=>foundry.nue.Tour.activeTour?.exit());return page;
}
let gm,player;
try{
 gm=await join(gmName);
 const data=await gm.evaluate(async()=>{
   const pack=game.packs.get("svellheim-deeds-of-legend.campaign-actors");
   const f=globalThis.companionProbe={oldScene:game.scenes.active?.id,ids:[],messageIds:[]};
   for(const id of ["5cd5d729b85dd018","a92aa1898016be9b"]){
     const a=await game.actors.importFromCompendium(pack,id,{}, {keepId:false,renderSheet:false});
     f.ids.push(a.id);
     if(a.type!=="character"||!a.getFlag("heroes-of-legend","npc")?.enabled)throw Error("Requires standard NPC builds");
   }
   const name="Defender "+foundry.utils.randomID(6),u=await User.create({name,character:f.ids[1],role:CONST.USER_ROLES.PLAYER});
   f.user=u.id;
   await game.actors.get(f.ids[1]).update({["ownership."+u.id]:3});
   const s=await Scene.create({name:"Companion combat test",width:1200,height:800,tokenVision:false});
   f.scene=s.id;
   const tokens=await s.createEmbeddedDocuments("Token",f.ids.map((id,i)=>({actorId:id,name:game.actors.get(id).name,actorLink:true,x:150+i*150,y:150})));
   const tokenIds=f.ids.map(id=>tokens.find(t=>t.actorId===id).id);
   await s.activate();
   return {name,ids:f.ids,scene:s.id,tokenIds};
 });
 await gm.waitForFunction(id=>canvas.ready&&canvas.scene?.id===id,data.scene);
 player=await join(data.name);
 for(const [index,ability] of ["spell:flame:1","arms:bladework:1"].entries()){
   const src=data.ids[index];
   await gm.evaluate(async({src,ability})=>{await game.actors.get(src).sheet.useWorkshopAbility(ability);},{src,ability});
   const handle=await gm.waitForFunction(src=>game.messages.contents.findLast(m=>m.getFlag("heroes-of-legend","attackCard")?.actorUuid==="Actor."+src)?.id,src);
   const id=await handle.jsonValue();
   const card=await gm.evaluate(id=>{const m=game.messages.get(id);return {...m.getFlag("heroes-of-legend","attackCard"),dice:m.rolls.length}},id);
   assert.equal(card.dice,0);assert.equal(card.perspective,"defender");
   const amount={weak:5,standard:3,strong:2};
   if(index===0)assert.deepEqual(card.outcomes,Object.fromEntries(Object.entries(amount).map(([t,n])=>[t,n+" fire damage"])));
   const responder=index===0?player:gm,defender=data.ids[1-index];
   if(index===1){
     const err=await gm.evaluate(async({id,t})=>{
       canvas.tokens.get(t).control({releaseOthers:true});
       const {chooseDefender}=await import("/systems/heroes-of-legend/dialogs/defender-choice.mjs");
       try{await chooseDefender(id);return null;}catch(e){return e.message;}
     },{id,t:data.tokenIds[index]});
     assert.match(err,/attacker is selected/);
     await gm.evaluate(t=>canvas.tokens.get(t).control({releaseOthers:true}),data.tokenIds[1-index]);
   }
   await responder.evaluate(async id=>{const {chooseDefender}=await import("/systems/heroes-of-legend/dialogs/defender-choice.mjs");await chooseDefender(id)},id);
   await responder.locator(".hol-roll-dialog button[data-action=roll]").click();
   await gm.waitForFunction(id=>game.messages.some(m=>m.getFlag("heroes-of-legend","roll")?.attackMessageId===id),id);
   const r=await gm.evaluate(id=>game.messages.contents.findLast(m=>m.getFlag("heroes-of-legend","roll")?.attackMessageId===id).getFlag("heroes-of-legend","roll"),id);
   assert.equal(r.actorUuid,"Actor."+defender);assert.equal(r.mode,"defense");
   assert.equal(r.attackOutcome.components[0].amount,Number.parseInt(card.outcomes[r.tier],10));
   console.log(card.title,"→",r.tier,"defense:",r.attackOutcome.text);
   await gm.evaluate(id=>game.actors.get(id).sheet.close(),src);
 }
 // Reproduce a client's lost transport while the GM stays in the world.
 const socket=await player.evaluate(()=>game.socket.id);
 await player.evaluate(()=>game.socket.io.engine.transport.ws.close());
 await player.waitForFunction(old=>globalThis.game?.ready&&game.socket?.connected&&game.socket.id!==old,socket,{timeout:60000});
 await player.waitForFunction(id=>!!game.actors.get(id)&&game.messages.some(m=>m.getFlag("heroes-of-legend","attackCard")?.actorUuid==="Actor."+id),data.ids[1]);
 console.log("Player reconnected and recovered the NPC and its attack card.");
}finally{
 try{
   if(player)await player.close();
   if(gm)await gm.evaluate(async()=>{
     const f=globalThis.companionProbe;if(!f)return;
     if(f.oldScene&&game.scenes.get(f.oldScene))await game.scenes.get(f.oldScene).activate();
     for(const m of game.messages.filter(m=>f.ids.includes(m.speaker?.actor)||f.ids.some(id=>m.getFlag("heroes-of-legend","nativeWorkshopRequest")?.actorUuid==="Actor."+id)))await m.delete();
     if(f.scene)await game.scenes.get(f.scene)?.delete();
     if(f.user)await game.users.get(f.user)?.delete();
     for(const id of f.ids)await game.actors.get(id)?.delete();
   });
 }finally{await browser.close();}
}
