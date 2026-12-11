import test from "node:test";
import assert from "node:assert/strict";
test("a blank HP correction stays invalid even when the amount is filled in", async () => {
 const previous = globalThis.foundry;
 globalThis.foundry = {applications:{api:{ApplicationV2:class {}, HandlebarsApplicationMixin:base=>base}}};
 try {
  const {RecoveryPanel} = await import("../src/applications/recovery.mjs");
  const recovery = Object.create(RecoveryPanel.prototype);
  const fields = {"[name=kind]":"correct", "[name=hp]":"  ", "[name=amount]":"6"};
  recovery.element = {querySelector:selector => selector in fields ? {value:fields[selector]} : null};
  assert.ok(Number.isNaN(recovery.draft().hp));
  assert.equal(recovery.draft().amount,6);
 } finally {
  globalThis.foundry = previous;
 }
});
test("default combat sides follow document type even for shared creatures and DA heroes",async()=>{
 const {combatSide}=await import("../src/services/combat.mjs");
 const hero={actor:{type:"character",hasPlayerOwner:false},getFlag:()=>undefined};
 const creature={actor:{type:"creature",hasPlayerOwner:true},getFlag:()=>undefined};
 assert.equal(combatSide(hero),"players");
 assert.equal(combatSide(creature),"opposition");
 assert.equal(combatSide({...creature,getFlag:()=>"players"}),"players");
});
