import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import path from "node:path";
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
const evidenceDir = process.env.HOL_TRACKER_EVIDENCE;
if (evidenceDir) await mkdir(evidenceDir, { recursive: true });
let gm, player, fixture;

async function join(name) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.addInitScript(() => { localStorage.setItem("core.maxFPS", "10"); });
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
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
  await page.waitForFunction(id => ui.combat.viewed?.id === id && canvas.ready &&
    canvas.scene?.id === ui.combat.viewed.scene?.id, combatId);
  const userConfig = page.locator('.user-config [data-action="close"]:visible');
  if (await userConfig.count()) await userConfig.click();
}

const row = (page, id) => page.locator(`.combat-tracker .combatant[data-combatant-id="${id}"]`);
const control = (container, action) => container.locator(`[data-hol-tracker-action="${action}"]`);
const playersLabel = { players: "Allies", opposition: "Enemies" };

async function recordTracker(page, label) {
  if (!evidenceDir) return;
  const id = await page.evaluate(() => ui.combat.element.id);
  await page.locator(`[id="${id}"]`).screenshot({ path: path.join(evidenceDir, label + ".png") });
}

async function expectNativeOrder(page, combatId) {
  await page.waitForFunction(id => {
    const combat = game.combats.get(id);
    const rows = Array.from(ui.combat.element.querySelectorAll(".combatant[data-combatant-id]"),
      row => row.dataset.combatantId);
    const native = combat.turns.filter(combatant => combatant.visible).map(combatant => combatant.id);
    return JSON.stringify(rows) === JSON.stringify(native);
  }, combatId);
}

async function chooseSide(page, combatantId, side) {
  const label = `Move to ${playersLabel[side]}`;
  await row(page, combatantId).click({ button: "right" });
  // The native menu can animate while the new scene sidebar settles. Dispatch
  // its own click handler without relying on the animated screen coordinates.
  await page.getByText(label, { exact: true }).evaluate(node => node.click());
  await page.waitForFunction(({ id, side }) =>
    ui.combat.viewed.combatants.get(id)?.getFlag("heroes-of-legend", "side") === side,
  { id: combatantId, side });
}

async function openingRoll(page, combatId, face, gmStarts) {
  // Keep the native configured Roll implementation, die face mapping, chat
  // serialization and authoritative result. Only substitute the die RNG.
  await page.evaluate(face => {
    globalThis.holTrackerRandomUniform = CONFIG.Dice.randomUniform;
    CONFIG.Dice.randomUniform = () => (6 - face + 0.5) / 6;
  }, face);
  try {
    if (gmStarts) {
      await page.locator('.combat-controls [data-action="startCombat"]').click();
      await page.getByRole("button", { name: "Opening roll", exact: true }).click();
    } else {
      await control(page, "opening-roll").click();
    }
    await page.waitForFunction(({ combatId, face }) => {
      const combat = game.combats.get(combatId);
      const state = combat.getFlag("heroes-of-legend", "encounter");
      const request = game.messages.find(message => {
        const action = message.getFlag("heroes-of-legend", "combatRequest");
        return action?.combatUuid === combat.uuid && action.kind === "start" && message.author.id === game.user.id;
      });
      return state?.opening?.total === 3 * face && state.opening.faces.length === 3 &&
        state.opening.faces.every(value => value === face) && request?.rolls[0]?.formula === "3d6" &&
        combat.combatants.every(combatant => combatant.initiative === null);
    }, { combatId, face });
  } finally {
    await page.evaluate(() => {
      CONFIG.Dice.randomUniform = globalThis.holTrackerRandomUniform;
      delete globalThis.holTrackerRandomUniform;
    });
  }
}

async function readyFor(page, combatId, round, side) {
  await page.waitForFunction(({ combatId, round }) => {
    const state = game.combats.get(combatId).getFlag("heroes-of-legend", "encounter");
    return state?.round === round && state.current === null;
  }, { combatId, round });
  await page.waitForFunction(({ round, label }) => {
    const tracker = ui.combat.element;
    return tracker.querySelector(".encounter-title")?.textContent.trim() === `Round ${round}` &&
      tracker.querySelector("[data-hol-tracker-status]")?.textContent.trim() === `${label} act next`;
  }, { round, label: playersLabel[side] });
}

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
      const actor = await Actor.create({ name, type: "creature", system: { speed: 6 }, ownership: name === "Tracker secret" ? {} : { [user.id]: 3 },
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

    await hidden.update({ hidden: true, initiative: 20 });
    await secret.update({ hidden: true });
    await summon.setFlag(ID, "side", "players");
    Object.assign(f, { primary: primaryCombat.id, secondary: otherCombat.id, ally: ally.id,
      hidden: hidden.id, secret: secret.id, secretToken: secret.token.id, summon: summon.id, other: other.id, scene: main.id, otherScene: secondary.id });
    return f;
  });
  player = await join(fixture.owner);
  await Promise.all([showTracker(gm, fixture.primary), showTracker(player, fixture.primary)]);

  await row(gm, fixture.secret).waitFor();
  await row(player, fixture.hidden).waitFor();
  await row(player, fixture.secret).waitFor({ state: "detached" });
  for (const client of [gm, player]) {
    assert.equal(await client.locator(".hol-encounter, .hol-encounter-panel").count(), 0);
  }
  await row(player, fixture.ally).click({ button: "right" });
  assert.equal(await player.getByText("Move to Allies", { exact: true }).count(), 0);
  assert.equal(await player.getByText("Move to Enemies", { exact: true }).count(), 0);
  await player.keyboard.press("Escape");
  await chooseSide(gm, fixture.ally, "players");
  await chooseSide(gm, fixture.ally, "opposition");
  await chooseSide(gm, fixture.ally, "players");

  await gm.locator('.combat-controls [data-action="startCombat"]').click();
  await gm.getByRole("button", { name: "Allies start", exact: true }).click();
  await control(row(player, fixture.ally), "take-turn").waitFor();
  assert.equal(await control(row(player, fixture.secret), "take-turn").count(), 0);
  assert.equal(await control(row(gm, fixture.summon), "take-turn").count(), 0);
  await control(row(player, fixture.ally), "take-turn").click();
  await Promise.all([expectCurrent(gm, fixture.primary, fixture.ally), expectCurrent(player, fixture.primary, fixture.ally)]);
  await recordTracker(player, "owner-active-native-row");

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
  await Promise.all([expectNativeOrder(gm, fixture.primary), expectNativeOrder(player, fixture.primary)]);
  await Promise.all([expectCurrent(gm, fixture.primary, fixture.ally), expectCurrent(player, fixture.primary, fixture.ally)]);

  await gm.evaluate(async f => game.combats.get(f.primary).combatants.get(f.secret).update({ hidden: false }), fixture);
  await row(player, fixture.secret).waitFor();
  await gm.evaluate(async f => game.combats.get(f.primary).combatants.get(f.secret).update({ hidden: true }), fixture);
  await row(player, fixture.secret).waitFor({ state: "detached" });

  await gm.evaluate(async f => {
    await game.combats.get(f.primary).combatants.get(f.secret).update({ hidden: false });
    await game.scenes.get(f.scene).tokens.get(f.secretToken).update({ hidden: true });
  }, fixture);
  await player.waitForFunction(f => game.scenes.get(f.scene).tokens.get(f.secretToken).hidden, fixture);
  await row(player, fixture.secret).waitFor();

  await gm.evaluate(async f => game.combats.get(f.primary).deleteEmbeddedDocuments("Combatant", [f.ally]), fixture);
  await row(player, fixture.ally).waitFor({ state: "detached" });
  await Promise.all([expectCurrent(gm, fixture.primary, null), expectCurrent(player, fixture.primary, null)]);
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
  await control(row(player, fixture.reserve), "take-turn").click();
  await Promise.all([expectCurrent(gm, fixture.primary, fixture.reserve), expectCurrent(player, fixture.primary, fixture.reserve)]);
  await control(row(player, fixture.reserve), "finish-turn").click();
  await control(row(player, fixture.hidden), "take-turn").click();
  await Promise.all([expectCurrent(gm, fixture.primary, fixture.hidden), expectCurrent(player, fixture.primary, fixture.hidden)]);
  console.log("PASS: native enlistment, initiative reorder, owner/hidden visibility, summon exclusion, active removal, scene switching, and reload.");
  for (const { face, startingSide, gmStarts } of [
    { face: 4, startingSide: "players", gmStarts: false },
    { face: 3, startingSide: "opposition", gmStarts: true },
  ]) {
    const roundFixture = await gm.evaluate(async ({ f, face }) => {
      const scene = await Scene.create({ name: `Tracker opening ${3 * face}`, width: 1000, height: 800,
        navigation: true, tokenVision: false });
      holTrackerFixture.scenes.push(scene.id);
      const combat = await Combat.create({ name: scene.name, scene: scene.id, active: true });
      holTrackerFixture.combats.push(combat.id);
      const actors = [f.actors[0], f.actors[1], f.actors[5]].map(id => game.actors.get(id));
      await scene.createEmbeddedDocuments("Token", actors.map((actor, index) => ({
        name: actor.name, actorId: actor.id, actorLink: true, x: 100 + index * 120, y: 100,
      })));
      await foundry.documents.TokenDocument.implementation.createCombatants(scene.tokens.contents, { combat });
      const [ally, reserve, enemy] = actors.map(actor =>
        combat.combatants.find(combatant => combatant.actorId === actor.id)?.id);
      await scene.activate();
      return { id: combat.id, ally, reserve, enemy };
    }, { f: fixture, face });
    const { id, ally, reserve, enemy } = roundFixture;
    await Promise.all([showTracker(gm, id), showTracker(player, id)]);
    await chooseSide(gm, ally, "players");
    await chooseSide(gm, reserve, "players");
    await openingRoll(gmStarts ? gm : player, id, face, gmStarts);
    const order = startingSide === "players"
      ? [[player, ally, "players"], [gm, enemy, "opposition"], [player, reserve, "players"]]
      : [[gm, enemy, "opposition"], [player, ally, "players"], [gm, reserve, "players"]];

    for (const round of [1, 2, 3]) {
      for (const [client, combatantId, side] of order) {
        await Promise.all([readyFor(gm, id, round, side), readyFor(player, id, round, side)]);
        await expectNativeOrder(player, id);
        assert.equal(await control(row(player, enemy), "take-turn").count(), 0, "unowned row control");
        const wrongSide = side === "players" ? [enemy] : [ally, reserve];
        for (const other of wrongSide) {
          assert.equal(await control(row(gm, other), "take-turn").count(), 0, "wrong side row control");
        }
        if (round === 2 && combatantId === order[0][1]) {
          const wrongSide = side === "players" ? "opposition" : "players";
          await gm.evaluate(async ({ id, wrongSide }) => {
            await game.combats.get(id).update({ "flags.heroes-of-legend.encounter.nextSide": wrongSide });
          }, { id, wrongSide });
          await player.reload();
          await player.waitForFunction(() => globalThis.game?.ready && canvas.ready, null, { timeout: 60_000 });
          await showTracker(player, id);
          await readyFor(player, id, round, side);
          const storedSide = await player.evaluate(id =>
            game.combats.get(id).getFlag("heroes-of-legend", "encounter").nextSide, id);
          assert.equal(storedSide, wrongSide, "fixture wrote a stale persisted nextSide");
          await recordTracker(player, `opening-${3 * face}-round-2-reload`);
        }
        await control(row(client, combatantId), "take-turn").click();
        await Promise.all([expectCurrent(gm, id, combatantId), expectCurrent(player, id, combatantId)]);
        if (round === 2 && combatantId === order[0][1]) {
          const corrected = await gm.evaluate(id => game.combats.get(id).getFlag("heroes-of-legend", "encounter").nextSide, id);
          assert.equal(corrected, side, "native Take Turn persists the corrected nextSide");
        }
        if (round === 1 && combatantId === order[0][1]) {
          assert.equal(await control(row(client, combatantId), "cancel-turn").count(), 1);
          await control(row(client, combatantId), "cancel-turn").click();
          await Promise.all([expectCurrent(gm, id, null), expectCurrent(player, id, null)]);
          await readyFor(client, id, round, side);
          await control(row(client, combatantId), "take-turn").click();
          await expectCurrent(client, id, combatantId);
          await control(row(client, combatantId), "cancel-turn").waitFor();
          const movement = await gm.evaluate(async ({ id, combatantId }) => {
            const token = game.combats.get(id).combatants.get(combatantId).token;
            const x = token.x;
            const destination = x + token.parent.grid.size;
            const completed = await token.move({ x: destination, y: token.y }, { animate: false });
            return { completed, before: x, after: token.x, destination };
          }, { id, combatantId });
          assert.equal(movement.completed, true, "native TokenDocument movement completed");
          assert.notEqual(movement.before, movement.after);
          assert.equal(movement.after, movement.destination);
          await player.waitForFunction(({ id, combatantId, x }) =>
            game.combats.get(id).combatants.get(combatantId).token.x === x,
          { id, combatantId, x: movement.after });
          for (const observer of new Set([gm, client])) {
            await control(row(observer, combatantId), "cancel-turn").waitFor({ state: "detached" });
            await control(row(observer, combatantId), "finish-turn").waitFor();
          }
          await recordTracker(client, `opening-${3 * face}-native-movement`);
          console.log(`PASS: native token movement ${movement.before} → ${movement.after} removed Cancel Turn while preserving Finish Turn.`);
        }
        if (combatantId === enemy) {
          assert.equal(await control(row(player, enemy), "finish-turn").count(), 0, "unowned finish control");
        }
        await control(row(client, combatantId), "finish-turn").click();
      }
    }
    await Promise.all([readyFor(gm, id, 4, startingSide), readyFor(player, id, 4, startingSide)]);
    const proof = await gm.evaluate(id => {
      const state = game.combats.get(id).getFlag("heroes-of-legend", "encounter");
      const end = state.history.filter(event => event.kind === "end");
      return {
        total: state.opening.total, faces: state.opening.faces,
        startingSide: state.startingSide, rounds: [1, 2, 3].map(round =>
          end.filter(event => event.round === round).map(event => event.id)),
      };
    }, id);
    assert.deepEqual(proof.rounds, Array.from({ length: 3 }, () => order.map(([, id]) => id)));
    console.log(`PASS: native opening ${proof.total} (${proof.faces.join("/")}), ${startingSide} start rounds 1–3, order ${order.map(([, , side]) => side).join(" → ")}, and corrected stale round-2 side after reload.`);
    await recordTracker(gm, `opening-${3 * face}-round-4-gm`);
  }
  assert.deepEqual(errors, []);
  console.log("PASS: native two-client combat controls and synchronized tracker state.");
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
      tracker: ui.combat.element?.innerText,
      notices: document.querySelector("#notifications")?.innerText,
    })).catch(failure => failure.message)));
  console.error(error);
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
