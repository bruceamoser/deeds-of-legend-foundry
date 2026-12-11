import assert from "node:assert/strict";
import { chromium } from "playwright";
import { selectTestUser } from "./helpers/login.mjs";

const url = process.env.HOL_TEST_URL;
if (!url || !["localhost", "127.0.0.1"].includes(new URL(url).hostname) ||
    process.env.HOL_TEST_ALLOW_WRITES !== "1" || process.env.HOL_TEST_ISOLATED_WORLD !== "1")
  throw new Error("Use an explicitly authorized isolated local world.");

const browser = await chromium.launch({
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const errors = [];
let gm, player, fixture;

async function join(name) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.addInitScript(() => { localStorage.setItem("core.maxFPS", "10"); });
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  await page.addLocatorHandler(page.locator(".tour-overlay"), async () => {
    await page.evaluate(() => foundry.nue.Tour.activeTour?.exit());
  });
  await page.goto(new URL("/join", url).href);
  await selectTestUser(page, name);
  await page.locator('button[name="join"]').click();
  await page.waitForFunction(() => globalThis.game?.ready && canvas.ready, null, { timeout: 60_000 });
  await page.evaluate(() => foundry.nue.Tour.activeTour?.exit());
  return page;
}

async function showTracker(page, combatId) {
  await page.evaluate(() => {
    ui.sidebar.expand();
    ui.sidebar.changeTab("combat", "primary");
  });
  await page.waitForFunction(id => ui.combat.viewed?.id === id, combatId);
}

async function openPanel(page, id) {
  await page.evaluate(async id => {
    const { openEncounterPanel } = await import("/systems/heroes-of-legend/applications/encounter.mjs");
    await openEncounterPanel(game.combats.get(id));
  }, id);
  await page.locator(".hol-encounter-panel").waitFor();
}

const row = (page, id) => page.locator(`.combat-tracker .combatant[data-combatant-id="${id}"]`);
const panel = page => page.locator(".hol-encounter-panel");

async function expectCurrent(page, combatId, expected) {
  await page.waitForFunction(({ combatId, expected }) => {
    const combat = game.combats.get(combatId);
    return ui.combat.viewed === combat &&
      (combat.combatant?.id ?? null) === expected &&
      (ui.combat.element.querySelector(".combatant.active")?.dataset.combatantId ?? null) === expected;
  }, { combatId, expected });
}

try {
  gm = await join(process.env.HOL_TEST_USER ?? "Gamemaster");
  fixture = await gm.evaluate(async () => {
    const ID = "heroes-of-legend";
    const f = globalThis.holTrackerFixture = {
      users: [], actors: [], scenes: [], combats: [], previousScene: game.scenes.active?.id,
    };
    const user = await User.create({ name: `Tracker owner ${foundry.utils.randomID(5)}`, role: CONST.USER_ROLES.PLAYER });
    f.users.push(user.id);
    f.owner = user.name;
    const actors = [];
    for (const name of ["Tracker ally", "Tracker reserve", "Tracker hidden", "Tracker summon", "Tracker second scene", "Tracker secret"]) {
      const actor = await Actor.create({ name, type: "creature", ownership: name === "Tracker secret" ? {} : { [user.id]: 3 },
        ...(name === "Tracker summon" ? { flags: { [ID]: { summon: { record: {} } } } } : {}) });
      f.actors.push(actor.id);
      actors.push(actor);
    }
    const createScene = async name => {
      const scene = await Scene.create({ name, width: 1000, height: 800, navigation: true, tokenVision: false });
      f.scenes.push(scene.id);
      return scene;
    };
    const main = await createScene("Tracker primary scene");
    const secondary = await createScene("Tracker secondary scene");
    await main.activate();
    const createCombat = async scene => {
      const combat = await Combat.create({ name: scene.name, scene: scene.id, active: true });
      f.combats.push(combat.id);
      return combat;
    };
    const primaryCombat = await createCombat(main);
    const otherCombat = await createCombat(secondary);
    const enlist = async (scene, combat, candidates) => {
      await scene.createEmbeddedDocuments("Token", candidates.map((actor, index) => ({
        name: actor.name, actorId: actor.id, actorLink: true, x: 100 + 120 * index, y: 100,
      })));
      const tokens = candidates.map(actor => scene.tokens.find(token => token.actorId === actor.id));
      if (tokens.some(token => !token)) throw new Error("Fixture Token identities changed.");
      await foundry.documents.TokenDocument.implementation.createCombatants(tokens, { combat });
      return tokens.map(token => {
        const combatant = combat.combatants.find(entry => entry.token?.uuid === token.uuid);
        if (!combatant) throw new Error("Native enlistment missed a Token.");
        return combatant;
      });
    };
    // Set up the encounter with native combatants. The reserve is added live.
    const [ally, hidden, summon, secret] = await enlist(main, primaryCombat, [actors[0], actors[2], actors[3], actors[5]]);
    const [other] = await enlist(secondary, otherCombat, [actors[4]]);
    await ally.setFlag(ID, "side", "players");
    await hidden.update({ hidden: true, initiative: 20 });
    await secret.update({ hidden: true });
    await summon.setFlag(ID, "side", "players");
    Object.assign(f, { primary: primaryCombat.id, secondary: otherCombat.id, ally: ally.id,
      hidden: hidden.id, secret: secret.id, secretToken: secret.token.id, summon: summon.id, other: other.id, scene: main.id, otherScene: secondary.id });
    return f;
  });
  player = await join(fixture.owner);
  await Promise.all([showTracker(gm, fixture.primary), showTracker(player, fixture.primary)]);
  await Promise.all([openPanel(gm, fixture.primary), openPanel(player, fixture.primary)]);
  await row(gm, fixture.secret).waitFor();
  await row(player, fixture.hidden).waitFor();
  await panel(player).getByText("Tracker hidden", { exact: true }).waitFor();
  await row(player, fixture.secret).waitFor({ state: "detached" });
  assert.equal(await panel(player).getByText("Tracker secret", { exact: true }).count(), 0);

  await gm.evaluate(async f => {
    const { requestCombat } = await import("/systems/heroes-of-legend/services/combat.mjs");
    await requestCombat(game.combats.get(f.primary), "ambush", { side: "players" });
  }, fixture);
  await player.locator(".hol-encounter").getByRole("button", { name: "Take Turn · Tracker ally" }).click();
  await Promise.all([expectCurrent(gm, fixture.primary, fixture.ally), expectCurrent(player, fixture.primary, fixture.ally)]);
  assert.equal(await panel(player).locator(`[data-action="choose"][data-id="${fixture.summon}"]`).count(), 0);
  assert.equal(await gm.locator(".hol-encounter").getByRole("button", { name: "Take Turn · Tracker summon" }).count(), 0);

  fixture.reserve = await gm.evaluate(async f => {
    const actor = game.actors.get(f.actors[1]);
    const scene = game.scenes.get(f.scene);
    await scene.createEmbeddedDocuments("Token", [{ name: actor.name, actorId: actor.id, actorLink: true, x: 600, y: 100 }]);
    const token = scene.tokens.find(document => document.actorId === actor.id);
    const combat = game.combats.get(f.primary);
    await foundry.documents.TokenDocument.implementation.createCombatants([token], { combat });
    const combatant = combat.combatants.find(entry => entry.token?.uuid === token.uuid);
    await combatant.update({ initiative: 90, [`flags.heroes-of-legend.side`]: "players" });
    return combatant.id;
  }, fixture);
  await row(player, fixture.reserve).waitFor();
  await panel(player).getByText("Tracker reserve", { exact: true }).waitFor();
  await Promise.all([expectCurrent(gm, fixture.primary, fixture.ally), expectCurrent(player, fixture.primary, fixture.ally)]);

  await gm.evaluate(async f => game.combats.get(f.primary).combatants.get(f.secret).update({ hidden: false }), fixture);
  await row(player, fixture.secret).waitFor();
  await panel(player).getByText("Tracker secret", { exact: true }).waitFor();
  await gm.evaluate(async f => game.combats.get(f.primary).combatants.get(f.secret).update({ hidden: true }), fixture);
  await row(player, fixture.secret).waitFor({ state: "detached" });
  await panel(player).getByText("Tracker secret", { exact: true }).waitFor({ state: "detached" });

  await gm.evaluate(async f => {
    await game.combats.get(f.primary).combatants.get(f.secret).update({ hidden: false });
    await game.scenes.get(f.scene).tokens.get(f.secretToken).update({ hidden: true });
  }, fixture);
  await player.waitForFunction(f => game.scenes.get(f.scene).tokens.get(f.secretToken).hidden, fixture);
  await row(player, fixture.secret).waitFor();
  await panel(player).getByText("Tracker secret", { exact: true }).waitFor();

  await gm.evaluate(async f => game.combats.get(f.primary).deleteEmbeddedDocuments("Combatant", [f.ally]), fixture);
  await row(player, fixture.ally).waitFor({ state: "detached" });
  await panel(player).getByText("Tracker ally", { exact: true }).waitFor({ state: "detached" });
  await Promise.all([expectCurrent(gm, fixture.primary, null), expectCurrent(player, fixture.primary, null)]);
  assert.equal(await panel(player).locator(`[data-action="choose"][data-id="${fixture.summon}"]`).count(), 0);
  assert.equal(await gm.locator(".hol-encounter").getByRole("button", { name: "Take Turn · Tracker summon" }).count(), 0);
  await gm.evaluate(async id => game.scenes.get(id).view(), fixture.otherScene);
  await gm.waitForFunction(id => ui.combat.viewed?.id === id, fixture.secondary);
  await row(gm, fixture.other).waitFor();
  assert.equal(await row(gm, fixture.reserve).count(), 0);
  await row(player, fixture.reserve).waitFor();
  await gm.evaluate(async id => game.scenes.get(id).view(), fixture.scene);
  await row(gm, fixture.reserve).waitFor();

  const readPersistent = () => gm.evaluate(id => game.combats.get(id).toObject(), fixture.primary);
  const saved = await readPersistent();
  await player.reload();
  await player.waitForFunction(() => globalThis.game?.ready && canvas.ready, null, { timeout: 60_000 });
  await showTracker(player, fixture.primary);
  await expectCurrent(player, fixture.primary, null);
  await row(player, fixture.reserve).waitFor();
  assert.deepEqual(await readPersistent(), saved);
  await player.locator(".hol-encounter").getByRole("button", { name: "Take Turn · Tracker reserve" }).click();
  await Promise.all([expectCurrent(gm, fixture.primary, fixture.reserve), expectCurrent(player, fixture.primary, fixture.reserve)]);
  await player.locator(".hol-encounter").getByRole("button", { name: "Finish turn", exact: true }).click();
  await player.locator(".hol-encounter").getByRole("button", { name: "Take Turn · Tracker hidden" }).click();
  await Promise.all([expectCurrent(gm, fixture.primary, fixture.hidden), expectCurrent(player, fixture.primary, fixture.hidden)]);
  assert.deepEqual(errors, []);
  console.log("PASS: native two-client enlistment, initiative reordering, native owner/hidden visibility, summon exclusion, selected participant removal, scene switching, and reload.");
} catch (error) {
  const diagnostics = await Promise.all([gm, player].filter(Boolean).map(page =>
    page.evaluate(() => ({
      user: game.user.name, scene: canvas.scene?.name, viewed: ui.combat.viewed?.name,
      nativeTurn: ui.combat.viewed?.turn, nativeCurrent: ui.combat.viewed?.combatant?.id,
      nativeOrder: ui.combat.viewed?.turns.map(c => c.id),
      recordedCurrent: ui.combat.viewed?.getFlag("heroes-of-legend", "encounter")?.current,
      rows: Array.from(ui.combat.element?.querySelectorAll(".combat-tracker .combatant") ?? [], row => ({
        id: row.dataset.combatantId, active: row.classList.contains("active"), name: row.querySelector(".token-name")?.textContent.trim(),
      })),
      panel: document.querySelector(".hol-encounter-panel")?.innerText,
      notices: document.querySelector("#notifications")?.innerText,
    })).catch(failure => failure.message)));
  console.error("Tracker diagnostics:", JSON.stringify(diagnostics, null, 2));
  throw error;
} finally {
  await player?.context().close();
  try {
    if (gm) {
      const cleanupErrors = await gm.evaluate(async () => {
        const f = globalThis.holTrackerFixture;
        if (!f) return [];
        const errors = [];
        const attempt = async (label, action) => {
          try { await action(); } catch (error) { errors.push(`${label}: ${error.message}`); }
        };
        const messages = game.messages.filter(message => f.combats.some(id =>
          message.getFlag("heroes-of-legend", "combatRequest")?.combatUuid === `Combat.${id}`));
        if (messages.length) await attempt("Chat", () => ChatMessage.deleteDocuments(messages.map(message => message.id)));
        for (const [name, ids, collection] of [["Combat", f.combats, game.combats], ["Actor", f.actors, game.actors],
          ["User", f.users, game.users], ["Scene", f.scenes, game.scenes]]) {
          for (const id of ids) await attempt(name, async () => collection.get(id)?.delete());
        }
        if (f.previousScene) await attempt("Previous scene", async () => game.scenes.get(f.previousScene)?.activate());
        return errors;
      });
      assert.deepEqual(cleanupErrors, [], "Tracker fixture cleanup");
    }
  } finally {
    await browser.close();
  }
}
