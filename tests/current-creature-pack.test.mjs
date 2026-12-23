import test from "node:test";
import assert from "node:assert/strict";
import {readFile, access} from "node:fs/promises";
import {generateCurrentCreaturePack} from "../scripts/generate-current-creature-pack.mjs";
test("current creature publication keeps stable identities and uses pinned HP and CV",async()=>{
 const documents=await generateCurrentCreaturePack({check:true});
 const overrides=JSON.parse(await readFile(new URL("../static/data/forge-creatures.json",import.meta.url)));
 assert.equal(documents.length,192);
 const current = new Map(overrides.creatures.map(record => [record.id, record]));
 const art = JSON.parse(await readFile(new URL("../static/assets/creatures/manifest.json", import.meta.url)));
 const portraits = new Map(art.portraits.map(portrait => [portrait.id, portrait]));
 const replaced = [];
 for(const document of documents){
  const id=document.flags["heroes-of-legend"].catalogId;
  const old=JSON.parse(await readFile(new URL(`../content/packs/creatures/${id}.json`,import.meta.url)));
  assert.equal(document._id,old._id);
  assert.equal(document.img,`systems/heroes-of-legend/${portraits.get(id).asset}`,id);
  assert.equal(document.prototypeToken.texture.src,document.img,id);
  assert.deepEqual(document.prototypeToken.ring,old.prototypeToken.ring,id);
  if(document.img!==old.img){
   replaced.push(id);
   const oldAsset=old.img.replace(/^systems\/heroes-of-legend\//,"");
   assert(art.retainedAssets.some(asset=>asset.runtimePath===oldAsset),id);
   await access(new URL(`../static/${oldAsset}`,import.meta.url));
  }
  const record = current.get(id);
  assert.equal(document.name, record?.name ?? old.name, id);
  assert.equal(document.system.health.baseMax, record?.hp.max ?? old.system.health.baseMax, id);
  assert.equal(document.system.cv, record?.cv ?? old.system.cv, id);
  assert.equal(document.flags["heroes-of-legend"].sourceCommit,overrides.sourceCommit);
  for(const template of document.flags["heroes-of-legend"].monsterAbilityTemplates)assert.equal(template.source.commit,overrides.sourceCommit);
 }
 assert.deepEqual(replaced.sort(), [
  "creature-cavern-lurker","creature-chorus-maw","creature-gelatinous-cube",
  "creature-hook-beak","creature-mimic-chest","creature-owlbear","creature-rust-eater",
 ]);
 const dragon = documents.find(document => document.flags["heroes-of-legend"].catalogId === "creature-red-dragon");
 assert.equal(dragon.name, "Crownfire Dragon");
 const breath = dragon.system.actions.entries.find(action => action.name === "Furnace breath");
 assert.deepEqual(breath.outcomes, {weak: "14 + Burning 2", standard: "10 + Burning 1", strong: "6"});
 const adjustedBasicMelee = {
  adder: [2, 1, 1],
  "cinder-imp": [3, 2, 1],
  "clay-helper": [2, 1, 1],
  "giant-rat": [3, 2, 1],
  "restless-corpse": [3, 2, 1],
 };
 for (const [slug, damage] of Object.entries(adjustedBasicMelee)) {
  const { system } = documents.find(document => document.flags["heroes-of-legend"].catalogId === `creature-${slug}`);
  const { weak, standard, strong } = system.basicMelee;
  assert.deepEqual([weak, standard, strong], damage, slug);
 }
 assert.equal(documents.find(document => document.name === "Walking Furnace").system.cv, 41);
});

test("current native spell reserves start full and all 17 explicit action costs match the book", async () => {
 const expected = {
  basilisk: ["Stone stare", 2, 6],
  "battle-chaplain": ["Battle Mending", 1, 6],
  "dawn-emissary": ["Battle Mending", 3, 6],
  "grave-cultist": ["Grave thread", 1, 4],
  "harbor-siren": ["Undertow song", 2, 6],
  "hedge-sorcerer": ["Cinder dart", 1, 5],
  "kobold-emberkeeper": ["Hearth coal", 1, 4],
  "lizardfolk-starspeaker": ["Falling star", 2, 8],
  "moon-hart": ["Battle Mending", 3, 6],
  "mourning-bell": ["Funeral toll", 3, 12],
  "oath-devourer": ["Broken promise", 2, 8],
  "old-root-guardian": ["Root snare", 2, 6],
  "reed-piper": ["Bewildering note", 1, 4],
  "sorrow-ghost": ["Accusation", 2, 8],
  "starless-oracle": ["Future shock", 2, 10],
  "thorn-queen": ["Root snare", 2, 8],
  "tomb-sage": ["Unwritten memory", 3, 12],
 };
 const documents = await generateCurrentCreaturePack({check:true});
 const priced = {};
 for (const { system, flags } of documents) {
  const slug = flags["heroes-of-legend"].catalogId.slice("creature-".length);
  const actions = system.actions.entries.filter(({ spCost }) => spCost !== undefined);
  if (actions.length === 0) {
   assert.equal(system.sp, undefined, slug);
   continue;
  }
  assert.equal(actions.length, 1, slug);
  assert.equal(actions[0].category, "main", slug);
  assert.equal(system.sp.value, system.sp.max, slug);
  priced[slug] = [actions[0].name, actions[0].spCost, system.sp.max];
 }
 assert.deepEqual(priced, expected);
});
