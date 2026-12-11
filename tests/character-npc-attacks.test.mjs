import assert from "node:assert/strict";
import test from "node:test";
import { gmCharacterNpc, npcDefenseReference, spellDefenseReference } from "../src/services/character-npc-attacks.mjs";

test("only GM-controlled character Actors with the explicit NPC role use defender dice", () => {
  const actor = (type, enabled) => ({ type, getFlag: () => ({enabled}) });
  globalThis.game = {user:{isGM:true}};
  assert.equal(gmCharacterNpc(actor("character", true)), true);
  assert.equal(gmCharacterNpc(actor("character", false)), false);
  assert.equal(gmCharacterNpc(actor("creature", true)), false);
  game.user.isGM = false;
  assert.equal(gmCharacterNpc(actor("character", true)), false);
});

test("a character attack maps printed results into defense columns once and preserves riders", () => {
  const outcomes = {weak:"2 physical damage",standard:"3 physical damage",strong:"5 physical damage and step back"};
  const card = npcDefenseReference(" Agility ",outcomes,"Printed procedure");
  assert.deepEqual(card.outcomes,{weak:outcomes.strong,standard:outcomes.standard,strong:outcomes.weak});
  assert.equal(card.attributeKey,"agility");
  assert.equal(card.perspective,"defender");
  assert.equal(card.referenceMarkdown,"Printed procedure");
});

test("a spell needs one printed defense and a recognized damage sentence for numeric outcome text", () => {
  const bolt = {defenseAttribute:"Agility",effect:"Deal 2/3/5 fire damage."};
  assert.deepEqual(spellDefenseReference(bolt).outcomes,{weak:"5 fire damage",standard:"3 fire damage",strong:"2 fire damage"});
  assert.equal(spellDefenseReference({effect:"Return 5 HP to the target."}),null);
  assert.equal(spellDefenseReference({...bolt,defenseAttribute:"Agility or Fortitude"}),null);
  const manual=spellDefenseReference({...bolt,effect:"The target hears a bell."});
  assert.equal(manual.outcomes.strong,"Use the printed weak attack outcome.");
  assert.equal(manual.referenceMarkdown,"The target hears a bell.");
});
