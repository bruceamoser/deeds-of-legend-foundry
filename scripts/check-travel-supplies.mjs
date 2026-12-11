import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { selectTestUser } from "./helpers/login.mjs";

const url = process.env.HOL_TEST_URL;
if (url !== "http://localhost:30025" || process.env.HOL_TEST_ALLOW_WRITES !== "1" ||
    process.env.HOL_TEST_ISOLATED_WORLD !== "1" || process.env.HOL_NATIVE_RUNTIME_LEASE !== "workshop")
  throw new Error("Use the isolated local Workshop world.");

const portable = JSON.parse(await readFile("Build-Offs/revised/builds/ranger-level-1.hol.json", "utf8"));
const browser = await chromium.launch();
const errors = [];
async function join(name) {
  const page = await browser.newPage({viewport:{width:1440, height:1000}});
  await page.addInitScript(() => localStorage.setItem("core.noCanvas", "true"));
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(url + "/join");
  await selectTestUser(page, name);
  await page.locator('button[name="join"]').click();
  await page.waitForFunction(() => globalThis.game?.ready, null, {timeout:60000});
  await page.evaluate(() => foundry.nue.Tour.activeTour?.exit());
  return page;
}

let gm, player, actorId;
async function openCharacter() {
  await player.evaluate(async id => {
    const sheet = game.actors.get(id).sheet;
    await sheet.render({force:true});
    await sheet.mountReady;
  }, actorId);
}

function supplies() {
  return gm.evaluate(id => {
    const items = game.actors.get(id).items;
    const dice = key => items.filter(item => item.system.catalogId === key).map(item => item.system.inventoryDie).sort((a,b)=>a-b);
    return { food:dice("item-food-bundle"), water:dice("item-water-flask"), ammo:dice("item-ammunition-bundle") };
  }, actorId);
}

try {
  gm = await join(process.env.HOL_TEST_GM ?? "Gamemaster");
  assert.equal(await gm.evaluate(() => game.world.id), process.env.HOL_TEST_WORLD);
  const fixture = await gm.evaluate(async portable => {
    const system = game.system.id;
    const fixture = globalThis.__dailySuppliesFixture = { settings:{} };
    for (const kind of ["food","water","ammunition"]) {
      const key = "trackConsumable-" + kind;
      fixture.settings[key] = game.settings.get(system,key);
      await game.settings.set(system,key,true);
    }
    const user = await User.create({name:"Supplies " + foundry.utils.randomID(6), role:CONST.USER_ROLES.PLAYER});
    fixture.user = user.id;
    fixture.name = user.name;
    const actor = await Actor.create({name:"Travel supplies ranger", type:"character", ownership:{[user.id]:CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER}});
    fixture.actor = actor.id;
    portable.draft.name = actor.name;
    await actor.importFromJSON(JSON.stringify(portable));
    await user.update({character:actor.id});
    return fixture;
  }, portable);
  actorId = fixture.actor;
  player = await join(fixture.name);
  await openCharacter();
  const sheet = player.locator(".hol-workshop-character");
  const travel = sheet.getByRole("button",{name:"Travel",exact:true});
  await expect(travel).toBeVisible();
  await mkdir("test-results/travel-supplies",{recursive:true});
  await player.screenshot({path:"test-results/travel-supplies/controls.png",clip:await sheet.locator(".rest-controls").boundingBox()});
  await expect(sheet.locator('[data-action="brief-rest"]')).toBeVisible();
  const night = sheet.locator('[data-action="nights-rest"]');
  await expect(night).toBeVisible();
  const travelBox = await travel.boundingBox(), nightBox = await night.boundingBox();
  assert(Math.abs(travelBox.y - nightBox.y) < 4, "Travel and rest controls should share a row");
  const start = await supplies();
  assert(start.food.length && start.water.length && start.ammo.length);
  const changed = (dice, next) => [next, ...dice.slice(1)].sort((a,b)=>a-b);
  assert.equal(start.food[0],8);
  assert.equal(start.water[0],6);
  await player.evaluate(() => { CONFIG.Dice.randomUniform = () => 0.99; });
  await gm.evaluate(() => { CONFIG.Dice.randomUniform = () => 0.99; });
  await travel.click();
  await expect.poll(supplies).toEqual({food:changed(start.food,6),water:changed(start.water,4),ammo:start.ammo});
  console.log("One Travel click checked a single food supply and water supply across player and DA clients.");

  await sheet.getByRole("tab",{name:"Inventory",exact:true}).click();
  const ammo = sheet.getByRole("row").filter({has:player.getByRole("button",{name:"Ammunition Bundle",exact:true})}).first();
  for (const die of [10,12,20]) {
    await ammo.getByRole("button",{name:"Craft ammunition",exact:true}).click();
    await expect(ammo).toContainText("d"+die);
    await expect.poll(async ()=>(await supplies()).ammo.includes(die)).toBe(true);
  }
  await player.reload();
  await player.waitForFunction(()=>globalThis.game?.ready);
  await openCharacter();
  await expect(ammo).toContainText("d20");
  await ammo.getByRole("button",{name:"Use Ammunition Bundle",exact:true}).click();
  await player.evaluate(() => { CONFIG.Dice.randomUniform = () => 0.99; });
  await sheet.getByRole("button",{name:"Use & roll supply",exact:true}).click();
  await expect(ammo).toContainText("d12");
  console.log("Downtime raised ammunition d8 → d10 → d12 → d20. The die survived reload and stepped down to d12 on a 1.");

  const outfit = await gm.evaluate(id => game.actors.get(id).items.find(item=>item.system.catalogId==="item-travel-clothes")?.system.bulk,actorId);
  assert.equal(outfit,0);
  assert.deepEqual(errors,[]);
} catch (error) {
  if (player) console.error(await player.locator("#notifications").innerText(),await player.locator(".hol-workshop-character").innerText().then(s=>s.slice(-1700)));
  if (gm && actorId) console.error(await gm.evaluate(id => {
    const a=game.actors.get(id);
    return {gear:a.items.filter(i=>i.type==="equipment").map(i=>[i.name,i.system.quantity,i.system.carried,i.system.inventoryDie,i.system.consumableType]),ops:a.getFlag(game.system.id,"nativeWorkshopOperations"),actions:a.getFlag(game.system.id,"travelSupplyActions"),receipts:a.getFlag(game.system.id,"supplyActions"),
      requests:game.messages.filter(m=>m.getFlag(game.system.id,"nativeWorkshopRequest")?.actorUuid===a.uuid).map(m=>m.content).slice(-4)};
  },actorId));
  throw error;
} finally {
  try {
    await player?.close();
    await gm?.evaluate(async () => {
      const fixture=globalThis.__dailySuppliesFixture;
      if (!fixture) return;
      const actor=game.actors.get(fixture.actor);
      const messages=game.messages.filter(m=>(fixture.actor && m.speaker?.actor===fixture.actor) || (fixture.user && m.author?.id===fixture.user) ||
        (actor && m.getFlag(game.system.id,"nativeWorkshopRequest")?.actorUuid===actor.uuid));
      if (messages.length) await ChatMessage.deleteDocuments(messages.map(m=>m.id));
      await actor?.delete();
      await game.users.get(fixture.user)?.delete();
      for(const [key,value] of Object.entries(fixture.settings)) await game.settings.set(game.system.id,key,value);
    });
  } finally { await browser.close(); }
}
