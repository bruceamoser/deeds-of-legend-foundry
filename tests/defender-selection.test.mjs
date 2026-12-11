import test from "node:test";
import assert from "node:assert/strict";
import { attackDefender, attackTokenSnapshot, selectedDefender } from "../src/services/defender-selection.mjs";
const actor = { id: "hero", uuid: "Actor.hero" };
const token = { uuid: "Scene.s.Token.t", actor };
test("GM Defend uses the selected token, ignoring assigned character", () => {
  assert.deepEqual(selectedDefender({isGM:true,controlled:[{document:token}],character:{id:"other"}}),{actor,tokenUuid:token.uuid});
  assert.throws(()=>selectedDefender({isGM:true,character:actor}),/Select one token/);
  assert.throws(()=>selectedDefender({isGM:true,controlled:[token,token]}),/Select one token/);
  assert.throws(()=>selectedDefender({isGM:true,controlled:[{uuid:"empty"}]}),/has no Actor/);
});
test("player Defend always uses assigned character, ignoring controlled tokens", () => {
  assert.deepEqual(selectedDefender({character:actor,controlled:[{actor:{id:"other"}}],tokens:[token]}),{actor,tokenUuid:token.uuid});
  assert.deepEqual(selectedDefender({character:actor}),{actor,tokenUuid:null});
  assert.deepEqual(selectedDefender({character:actor,tokens:[token,{...token,uuid:"other"}]}),{actor,tokenUuid:null});
  assert.throws(()=>selectedDefender({controlled:[token]}),/No character is assigned/);
});

test("unlinked token with assigned Actor ID cannot redirect player defense",()=>{
 const synthetic={id:actor.id,uuid:"Scene.s.Token.unlinked.Actor.hero"};
 const unlinked={uuid:"Scene.s.Token.unlinked",actor:synthetic};
 assert.deepEqual(selectedDefender({character:actor,tokens:[unlinked],controlled:[unlinked]}),{actor,tokenUuid:null});
 assert.deepEqual(selectedDefender({isGM:true,character:actor,controlled:[unlinked]}),{actor:synthetic,tokenUuid:unlinked.uuid});
});

const attacker = { uuid: "Actor.npc", type: "character" };
const defender = { ...actor, type: "character" };
const attackerToken = { uuid: "Scene.s.Token.npc", documentName: "Token", actor: attacker };
const defenderToken = { ...token, documentName: "Token", actor: defender };
const linkedDuplicate = { ...defenderToken, uuid: "Scene.s.Token.duplicate" };
const documents = new Map([attackerToken, defenderToken, linkedDuplicate].map(doc => [doc.uuid, doc]));
const resolveToken = uuid => documents.get(uuid);
const declaration = (targets) => ({
  actorUuid: attacker.uuid,
  ...attackTokenSnapshot(attacker, {targets: targets.map(document => ({document})), controlled: [attackerToken]}),
});

test("GM defense uses the saved declaration despite controlling the attacker", () => {
  const attack = declaration([defenderToken]);
  assert.equal(attack.attackerTokenUuid, attackerToken.uuid);
  assert.deepEqual(attack.declaredDefenders, [{ tokenUuid: defenderToken.uuid, actorUuid: defender.uuid }]);
  assert.deepEqual(attackDefender(attack, { user:{isGM:true}, controlled:[attackerToken], resolveToken }),
    { actor:defender, tokenUuid:defenderToken.uuid });
});

test("GM defense with multiple declared tokens requires an explicit exact token", () => {
  const attack = declaration([defenderToken, linkedDuplicate]);
  const options = { user:{isGM:true}, resolveToken };
  assert.throws(() => attackDefender(attack, {...options,controlled:[attackerToken]}), /Select exactly one/);
  assert.throws(() => attackDefender(attack, {...options,controlled:[defenderToken,linkedDuplicate]}), /Select exactly one/);
  assert.equal(attackDefender(attack, {...options, controlled:[linkedDuplicate]}).tokenUuid, linkedDuplicate.uuid);
});

test("declared tokens that vanish or change actor do not fall back to controlled tokens", () => {
  const attack = declaration([defenderToken]);
  const options = { user:{isGM:true}, controlled:[linkedDuplicate] };
  assert.throws(() => attackDefender(attack, {...options, resolveToken: () => null}), /unavailable/);
  assert.throws(() => attackDefender(attack, {...options, resolveToken: () => ({...defenderToken,actor:attacker})}), /unavailable/);
});

test("untargeted GM defense preserves intentional selection and rejects the attacker", () => {
  const attack = declaration([]);
  const options = { user:{isGM:true}, resolveToken };
  assert.equal(attackDefender(attack, {...options, controlled:[defenderToken]}).tokenUuid, defenderToken.uuid);
  assert.throws(() => attackDefender(attack, {...options, controlled:[attackerToken]}), /attacker is selected/);
  assert.equal(attackDefender(declaration([attackerToken]), options).tokenUuid, attackerToken.uuid);
});

test("player defense binds a matching visible declaration while retaining independent assigned defense", () => {
  const options = { user:{character:defender}, resolveToken, controlled:[attackerToken], tokens:[defenderToken, linkedDuplicate] };
  assert.equal(attackDefender(declaration([attackerToken, linkedDuplicate]), options).tokenUuid, linkedDuplicate.uuid);
  assert.throws(() => attackDefender(declaration([linkedDuplicate]), {...options,visible:()=>false}), /unavailable/);
  assert.throws(() => attackDefender(declaration([linkedDuplicate, defenderToken]), options), /Select exactly one/);
  assert.equal(attackDefender(declaration([linkedDuplicate, defenderToken]), {...options,controlled:[linkedDuplicate]}).tokenUuid, linkedDuplicate.uuid);
  assert.deepEqual(attackDefender(declaration([attackerToken]), options), {actor:defender, tokenUuid:null});
});

test("a player with two heroes defends as the targeted owned hero or chooses one eligible target", () => {
  const player = { character:defender };
  const first = { ...defenderToken, actor: { ...defender, testUserPermission: () => true } };
  const second = { ...linkedDuplicate, actor: { ...defender, uuid:"Actor.second", testUserPermission: () => true } };
  const other = new Map([[first.uuid,first],[second.uuid,second],[attackerToken.uuid,attackerToken]]);
  const options = { user:player, resolveToken:uuid=>other.get(uuid) };

  assert.equal(attackDefender(declaration([second]), {...options,controlled:[first]}).actor.uuid, second.actor.uuid);
  assert.equal(attackDefender(declaration([second]), {...options,user:{}}).actor.uuid, second.actor.uuid);
  assert.throws(() => attackDefender(declaration([first,second]), options), /Select exactly one/);
  assert.equal(attackDefender(declaration([first,second]), {...options,controlled:[second]}).tokenUuid, second.uuid);
  assert.equal(attackDefender(declaration([]), {...options,controlled:[second]}).actor.uuid, second.actor.uuid);
  assert.throws(() => attackDefender(declaration([]), {...options,controlled:[first,second]}), /Select one owned token/);
  assert.equal(attackDefender(declaration([]), {...options,controlled:[attackerToken]}).actor.uuid, defender.uuid);
});

test("players can defend with an owned creature and choose between its linked tokens", () => {
  const creature = { uuid:"Actor.summon", type:"creature", testUserPermission:()=>true };
  const first = { ...defenderToken, actor:creature };
  const second = { ...linkedDuplicate, actor:creature };
  const player = { user:{character:defender}, resolveToken:uuid=>[first,second].find(token=>token.uuid===uuid) };

  assert.equal(attackDefender(declaration([first]), player).tokenUuid, first.uuid);
  assert.throws(() => attackDefender(declaration([first,second]), player), /Select exactly one/);
  assert.equal(attackDefender(declaration([first,second]), {...player,controlled:[second]}).tokenUuid, second.uuid);
  assert.equal(attackDefender(declaration([]), {...player,controlled:[first]}).actor.uuid, creature.uuid);
  assert.throws(() => attackDefender(declaration([first]), {...player,visible:()=>false}), /unavailable/);
});
