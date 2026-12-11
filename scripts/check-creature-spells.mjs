import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import { selectTestUser } from "./helpers/login.mjs";

const { HOL_TEST_URL: url, HOL_TEST_GM: gmName = "Gamemaster", HOL_TEST_PLAYER: playerName } = process.env;
if (!url || !["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname)
    || process.env.HOL_TEST_ALLOW_WRITES !== "1" || process.env.HOL_TEST_ISOLATED_WORLD !== "1" || !playerName)
  throw new Error("Use a disposable local world and set HOL_TEST_URL, HOL_TEST_PLAYER, HOL_TEST_ALLOW_WRITES=1 and HOL_TEST_ISOLATED_WORLD=1.");

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const run = randomUUID();
async function login(name) {
  const page = await browser.newPage({ viewport: { width: 1450, height: 1000 } });
  await page.addInitScript(() => localStorage.setItem("core.noCanvas", "true"));
  await page.goto(new URL("/join", url).href);
  await selectTestUser(page, name);
  await page.locator("button[name=join]").click();
  await page.waitForFunction(() => globalThis.game?.ready);
  return page;
}
try {
  const gm = await login(gmName);
  const player = await login(playerName);
  try {
    for (const [index, mode] of ["creature", "linked NPC", "unlinked NPC"].entries()) {
      const { aid, paidSource, freeSource, customArt } = await gm.evaluate(async ({ index, mode, run }) => {
        const system = "heroes-of-legend";
        const creatures = game.packs.get(system + ".creatures");
        const spells = game.packs.get(system + ".abilities");
        const campaign = game.packs.get("svellheim-deeds-of-legend.campaign-actors");
        const adder = await creatures.getDocument((await creatures.getIndex()).find(row => row.name === "Adder")._id);
        const source = index === 1 && campaign ? (await campaign.getDocuments()).find(doc => doc.type==="creature" && doc.getFlag(system,"npc")?.enabled) ?? adder : adder;
        const actor = await Actor.create({
          ...source.toObject(), _id: null, folder: null, name: run + " " + mode,
        }, { renderSheet: false });
        await actor.update({
          ["flags." + system + ".npc.enabled"]: index > 0,
          ["flags." + system + ".npc.profileLinked"]: index !== 2,
          "system.sp.max": 3, "system.sp.value": 3,
        });
        await actor.sheet.render({ force: true });
        return { aid: actor.id, customArt: adder.img,
          paidSource: (await spells.getDocument("f98ab25c0cbdaad0")).uuid,
          freeSource: (await spells.getDocument("9f9d3a30bdd3e4d2")).uuid };
      }, { index, mode, run });
      const zone = gm.locator("[data-creature-spells]:visible").last();
      async function drop(uuid) {
        const dt = await gm.evaluateHandle(uuid => {
          const dt = new DataTransfer();
          dt.setData("text/plain", JSON.stringify({ type: "Item", uuid }));
          return dt;
        }, uuid);
        try { await zone.dispatchEvent("drop", { dataTransfer: dt }); } finally { await dt.dispose(); }
      }
      async function embedded(name) {
        const handle = await gm.waitForFunction(({ aid, name }) => game.actors.get(aid).items.getName(name)?.id, { aid, name });
        return handle.jsonValue();
      }
      await drop(paidSource);
      const paid = await embedded("Burning Hands");
      await drop(freeSource);
      const free = await embedded("Fire Bolt");
      if (index === 0) {
        // Seed the actual 3.9.0 icon and check the world migration against chosen artwork.
        await gm.evaluate(async ({ aid, paid, customArt }) => {
          const actor = game.actors.get(aid);
          await game.settings.set("heroes-of-legend","artworkRevision",0);
          await actor.items.get(paid).update({ img: "systems/heroes-of-legend/assets/marks/crest.webp" });
          await actor.update({ img: customArt });
        }, { aid, paid, customArt });
        await gm.reload();
        await gm.waitForFunction(() => game.ready);
        await gm.waitForFunction(({ aid, paid }) => game.actors.get(aid).items.get(paid).img.includes("/icons/spells/"), { aid, paid });
        assert.equal(await gm.evaluate(id => game.actors.get(id).img, aid), customArt);
        await gm.evaluate(id => game.actors.get(id).sheet.render({ force: true }).then(() => true), aid);
      }
      const row = id => zone.locator("tr").filter({ has: gm.locator('[data-item-id="' + id + '"]') });
      for (const id of [paid, free]) assert.match(await row(id).locator("img").getAttribute("src"), /^systems\/heroes-of-legend\/assets\/icons\/spells\//);
      await row(free).locator("[data-action=openAbility]").click();
      await gm.locator("button[data-action=useAbility]:visible").last().click();
      await gm.waitForFunction(id => game.messages.some(m => m.getFlag("heroes-of-legend", "creatureAction")?.spellItemId === id), free);
      await gm.evaluate(({ aid, free }) => game.actors.get(aid).items.get(free).sheet.close().then(() => true), { aid, free });
      await row(paid).locator("[data-action=castCreatureSpell]").click();
      await gm.waitForFunction(id => game.messages.some(m => m.getFlag("heroes-of-legend", "paidCreatureAction")?.reference.spellItemId === id), paid);
      await gm.locator("[data-creature-sp-settle=pay]").last().evaluate(button => button.click());
      await player.waitForFunction(id => game.messages.some(m => m.getFlag("heroes-of-legend", "creatureAction")?.spellItemId === id), paid);
      assert.equal(await gm.evaluate(id => game.actors.get(id).system.sp.value, aid), 2);
      await row(paid).locator("[data-action=removeCreatureSpell]").click();
      await gm.waitForFunction(({ aid, paid }) => !game.actors.get(aid).items.has(paid), { aid, paid });
      await gm.evaluate(id => game.actors.get(id).sheet.close().then(() => true), aid);
      console.info("Verified spell drops, reading, casting, payment and removal on " + mode);
    }
  } finally {
    await gm.evaluate(async run => {
      for (const m of game.messages.filter(m => m.speaker.alias?.startsWith(run))) await m.delete();
      for (const a of game.actors.filter(a => a.name.startsWith(run))) await a.delete();
    }, run);
  }
} finally { await browser.close(); }
