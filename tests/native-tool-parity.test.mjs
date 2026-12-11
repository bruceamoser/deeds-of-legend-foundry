import test from "node:test";
import assert from "node:assert/strict";
import {spendParticipantBudget} from "../src/services/turn-budget.mjs";
import {startTurn} from "../src/rules/actions.mjs";
test("native tracker manual spend uses existing action arithmetic and preserves source state",()=>{
 const actor={effects:[],system:{health:{value:10}}};
 const combat={combatants:new Map([["hero",{actor}]])};
 const state={current:"hero",revision:1,round:1,history:[],budgets:{hero:startTurn({turnId:"test",speed:6})}};
 const spent=spendParticipantBudget(combat,state,{id:"hero",category:"main"},{},"main1");assert.equal(spent.budgets.hero.remaining.main,0);assert.equal(state.budgets.hero.remaining.main,1);
 const moved=spendParticipantBudget(combat,spent,{id:"hero",category:"movement"},{},"move1");assert.equal(moved.budgets.hero.movementSpent,1);assert.equal(moved.revision,3);
 const replay=spendParticipantBudget(combat,moved,{id:"hero",category:"movement"},{},"move1");assert.equal(replay.budgets.hero.movementSpent,1);
 assert.throws(()=>spendParticipantBudget(combat,state,{id:"other",category:"main"},{},"bad"),/active participant/);
 assert.throws(()=>spendParticipantBudget(combat,state,{id:"hero",category:"free"},{},"bad"),/Choose Main/);
});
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
