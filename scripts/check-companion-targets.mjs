import assert from "node:assert/strict";
import { chromium } from "playwright";
import { selectTestUser } from "./helpers/login.mjs";

const {
  HOL_TEST_URL: url,
  HOL_TEST_GM: gmName = "Gamemaster",
  HOL_TEST_ALLOW_WRITES: writes,
  HOL_TEST_ISOLATED_WORLD: isolated,
} = process.env;
if (!url || !["127.0.0.1", "localhost"].includes(new URL(url).hostname) ||
    writes !== "1" || isolated !== "1") {
  throw new Error("Use a disposable localhost Foundry world with the Svellheim campaign module.");
}

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
let gm;
let player;
const errors = [];
const fixtureKey = "__holCompanionTargets";
const system = "heroes-of-legend";

async function join(name) {
  const page = await browser.newPage({ viewport: { width: 1500, height: 1050 } });
  page.setDefaultTimeout(15000);
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem("core.maxFPS", "10"));
  await page.goto(new URL("/join", url).href);
  await selectTestUser(page, name);
  await page.locator("button[name=join]").click();
  await page.waitForFunction(() => globalThis.game?.ready && canvas.ready, null, { timeout: 60000 });
  await page.evaluate(async () => {
    foundry.nue.Tour.activeTour?.exit();
    ui.sidebar.expand();
    globalThis.__companionNotifications = [];
    const notifyError = ui.notifications.error.bind(ui.notifications);
    ui.notifications.error = (message, ...options) => {
      globalThis.__companionNotifications.push(String(message));
      return notifyError(message, ...options);
    };
  });
  await page.addStyleTag({ content: "#notifications { pointer-events: none; }" });
  return page;
}

async function focus(page, controlledId, targetIds = []) {
  await page.evaluate(async ({ controlledId, targetIds }) => {
    canvas.tokens.get(controlledId).control({ releaseOthers: true });
    for (const token of [...game.user.targets]) await token.setTarget(false);
    for (const id of targetIds) await canvas.tokens.get(id).setTarget(true, { releaseOthers: false });
  }, { controlledId, targetIds });
}

async function assertControl(page, tokenId) {
  assert.deepEqual(await page.evaluate(() => canvas.tokens.controlled.map(token => token.id)), [tokenId]);
}

async function waitForMessage(page, flag, property, value, before) {
  const match = await page.waitForFunction(({ system, flag, property, value, before }) => {
    const message = game.messages.find(doc => !before.includes(doc.id) && doc.getFlag(system, flag)?.[property] === value);
    if (!message) return false;
    return { id: message.id, data: message.getFlag(system, flag), totals: message.rolls.map(roll => roll.total) };
  }, { system, flag, property, value, before });
  return match.jsonValue();
}

async function chatCard(page, id) {
  await page.evaluate(() => {
    ui.sidebar.expand();
    ui.sidebar.changeTab("chat", "primary");
    ui.chat.scrollBottom();
  });
  return page.locator(`#chat [data-message-id="${id}"]`).first();
}

async function declareAttack(attacker, selector, expectedTargets) {
  const before = await gm.evaluate(() => game.messages.map(message => message.id));
  await gm.evaluate(async uuid => fromUuidSync(uuid).sheet.render({ force: true }), attacker.actorUuid);
  const sheet = gm.locator(attacker.role === "creature" ? ".hol-creature-sheet" : ".hol-workshop-character");
  if (attacker.role !== "creature") await sheet.getByRole("tab", { name: "Abilities", exact: true }).click();
  await sheet.locator(selector).click();
  const card = await waitForMessage(gm, "attackCard", "actorUuid", attacker.actorUuid, before);
  assert.deepEqual(card.totals, [], "Only the defender rolls");
  assert.equal(card.data.attributeKey, "agility");
  const targets = card.data.declaredDefenders?.map(defender => defender.tokenUuid) ?? card.data.suggestedDefenderTokenUuids;
  assert.deepEqual([...targets].sort(), [...expectedTargets].sort());
  await gm.evaluate(uuid => fromUuidSync(uuid).sheet.close(), attacker.actorUuid);
  return card;
}

async function defend(page, card, defender, { modifier, boons, banes, formula, damage, damageType }) {
  const before = await gm.evaluate(() => game.messages.map(message => message.id));
  const message = await chatCard(page, card.id);
  await message.getByRole("button", { name: "Defend", exact: true }).click();
  const dialog = page.locator(".hol-roll-dialog");
  await dialog.locator("[data-roll-formula]").waitFor();
  assert.match(await dialog.locator(".hol-roll-context").innerText(), new RegExp(defender.label));
  assert.equal(await dialog.locator("[name=attributeKey]").inputValue(), "agility");
  assert.equal(Number(await dialog.locator("[data-roll-value]").innerText()), modifier);
  assert.equal(await dialog.locator("[data-roll-formula]").innerText(), formula);
  await dialog.locator("[data-action=roll]").click();
  const roll = await waitForMessage(gm, "roll", "attackMessageId", card.id, before);
  const result = roll.data;
  assert.equal(result.actorUuid, defender.actorUuid);
  assert.equal(result.defenderTokenUuid, defender.tokenUuid);
  assert.equal(result.attributeKey, "agility");
  assert.equal(result.attribute, modifier);
  assert.equal(result.mode, "defense");
  assert.equal(result.boons, boons);
  assert.equal(result.banes, banes);
  assert.equal(result.formula, formula);
  assert.equal(result.dice.length, 3 + Math.abs(boons - banes));
  const faces = result.dice.map(die => die.face).sort((a, b) => a - b);
  assert.deepEqual([...result.retained].sort((a, b) => a - b), boons > banes ? faces.slice(-3) : faces.slice(0, 3));
  assert.equal(result.total, result.retained.reduce((total, face) => total + face, modifier));
  const expectedTier = result.retained.every(face => face === 1) ? "weak"
    : result.retained.every(face => face === 6) ? "strong"
    : result.total <= 8 ? "weak" : result.total <= 14 ? "standard" : "strong";
  assert.equal(result.tier, expectedTier);
  assert.deepEqual(roll.totals, [result.total]);
  const components = result.attackOutcome.components ??
    [{ type: result.attackOutcome.type, amount: result.attackOutcome.damage }];
  assert.deepEqual(components, [{ type: damageType, amount: damage[result.tier] }]);
  console.log(`${card.data.attackerName} · ${card.data.title} → ${defender.label} · ${formula} = ${result.total} · ${result.tier}`);
  return roll;
}

async function health() {
  return gm.evaluate(key => {
    const { sceneId, actors, tokens } = globalThis[key];
    const scene = game.scenes.get(sceneId);
    return {
      creature: scene.tokens.get(tokens.creature).actor.system.health.value,
      creatureBase: game.actors.get(actors.creature).system.health.value,
      lew: game.actors.get(actors.lew).system.health.value,
      kaelen: game.actors.get(actors.kaelen).system.health.value,
    };
  }, fixtureKey);
}

try {
  gm = await join(gmName);
  const fixture = await gm.evaluate(async key => {
    const system = "heroes-of-legend";
    const pack = game.packs.get("svellheim-deeds-of-legend.campaign-actors");
    if (!pack) throw new Error("Install and enable the Svellheim campaign module in the isolated world.");
    const state = globalThis[key] = {
      actors: {}, tokens: {}, oldScene: game.scenes.active?.id,
      initialMessages: game.messages.map(message => message.id),
    };
    for (const [role, id] of [["lew", "a92aa1898016be9b"], ["kaelen", "5cd5d729b85dd018"]]) {
      const actor = await game.actors.importFromCompendium(pack, id, {}, { keepId: false, renderSheet: false });
      state.actors[role] = actor.id;
      if (actor.type !== "character" || !actor.getFlag(system, "npc")?.enabled)
        throw new Error(`${actor.name} must be the imported NPC character build.`);
    }
    const creature = await Actor.create({
      name: "Target Creature", type: "creature",
      system: {
        health: { value: 40, baseMax: 40 }, attributes: { agility: { base: -2 } }, armor: 1,
        evasion: { banes: 1 }, threat: { banes: 1 },
        basicMelee: { weak: 5, standard: 3, strong: 2, defenseAttribute: "agility" },
      },
    });
    state.actors.creature = creature.id;
    const lew = game.actors.get(state.actors.lew);
    const kaelen = game.actors.get(state.actors.kaelen);
    if (lew.system.attributes.agility.base !== 1) throw new Error("Lew's printed Agility must be +1.");
    const user = await User.create({
      name: `Companion defense ${foundry.utils.randomID(5)}`,
      character: lew.id, role: CONST.USER_ROLES.PLAYER,
    });
    state.userId = user.id;
    for (const actor of [lew, kaelen]) await actor.update({ [`ownership.${user.id}`]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER });
    const scene = await Scene.create({
      name: "Companion target regression", width: 1200, height: 800, padding: 0, tokenVision: false,
      grid: { type: 1, size: 100 },
      tokens: [lew, creature, kaelen].map((actor, index) => ({
        name: actor.name, actorId: actor.id, actorLink: actor.id !== creature.id,
        x: 100 + 100 * index, y: 100,
      })),
    });
    state.sceneId = scene.id;
    const roles = {};
    for (const [role, id] of Object.entries(state.actors)) {
      const token = scene.tokens.find(token => token.actorId === id);
      state.tokens[role] = token.id;
      roles[role] = { role, id, actorUuid: token.actor.uuid, tokenUuid: token.uuid, tokenId: token.id };
    }
    await scene.activate();
    return { ...roles, sceneId: scene.id, playerName: user.name };
  }, fixtureKey);
  const lew = { ...fixture.lew, label: "Lew" };
  const kaelen = { ...fixture.kaelen, label: "Kaelen" };
  const creature = { ...fixture.creature, label: "Target Creature" };
  await gm.waitForFunction(id => canvas.ready && canvas.scene?.id === id, fixture.sceneId);

  const trainedMelee = { weak: 5, standard: 3, strong: 2 };
  for (const [attacker, action, title, damage, damageType] of [
    [lew, "ability-basic-melee", "Basic Melee", trainedMelee, "physical"],
    [lew, "arms:bladework:1", "Measured Cut", { weak: 6, standard: 4, strong: 3 }, "physical"],
    [kaelen, "ability-basic-unarmed", "Basic Unarmed", { weak: 2, standard: 1, strong: 1 }, "physical"],
  ]) {
    await focus(gm, attacker.tokenId, [creature.tokenId]);
    const card = await declareAttack(attacker, `[data-action=open-roll][data-id="${action}"]`, [creature.tokenUuid]);
    assert.ok(card.data.title.startsWith(title), card.data.title);
    assert.deepEqual(card.data.outcomes, Object.fromEntries(
      Object.entries(damage).map(([tier, amount]) => [tier, `${amount} ${damageType} damage`]),
    ));
    // Deliberately alter Foundry's current target after the declaration.
    await focus(gm, attacker.tokenId, [attacker === lew ? kaelen.tokenId : lew.tokenId]);
    const roll = await defend(gm, card, creature, { modifier: -2, boons: 1, banes: 0, formula: "4d6kh3 + (-2)", damage, damageType });
    await assertControl(gm, attacker.tokenId);
    const before = await health();
    const expectedHp = before.creature - Math.max(1, damage[roll.data.tier] - 1);
    const resultMessage = await chatCard(gm, roll.id);
    await resultMessage.getByRole("button", { name: "Apply Damage", exact: true }).click();
    await gm.waitForFunction(({ tokenUuid, expectedHp }) => fromUuidSync(tokenUuid)?.actor.system.health.value === expectedHp,
      { tokenUuid: creature.tokenUuid, expectedHp });
    await resultMessage.getByText(/Applied:.*Target Creature/).waitFor();
    assert.deepEqual(await health(), { ...before, creature: expectedHp });
    await assertControl(gm, attacker.tokenId);
  }

  const lewDefense = {
    modifier: 1, boons: 0, banes: 1, formula: "4d6kl3 + (1)",
    damage: { weak: 5, standard: 3, strong: 2 }, damageType: "physical",
  };
  const creatureAction = "[data-action=npcMelee]";
  await focus(gm, creature.tokenId, [lew.tokenId, kaelen.tokenId]);
  const ambiguous = await declareAttack(creature, creatureAction, [lew.tokenUuid, kaelen.tokenUuid]);
  const ambiguousCard = await chatCard(gm, ambiguous.id);
  await ambiguousCard.getByRole("button", { name: "Defend", exact: true }).click();
  await gm.waitForFunction(() => globalThis.__companionNotifications.some(
    message => /select exactly one of the attack's declared target tokens/i.test(message),
  ));
  assert.equal(await gm.locator(".hol-roll-dialog").count(), 0);
  await assertControl(gm, creature.tokenId);

  await focus(gm, creature.tokenId, [lew.tokenId]);
  const incoming = await declareAttack(creature, creatureAction, [lew.tokenUuid]);
  await defend(gm, incoming, lew, lewDefense);
  await assertControl(gm, creature.tokenId);

  player = await join(fixture.playerName);
  await player.waitForFunction(id => canvas.ready && canvas.scene?.id === id, fixture.sceneId);
  await focus(player, kaelen.tokenId);
  const forPlayer = await declareAttack(creature, creatureAction, [lew.tokenUuid]);
  const playerRoll = await defend(player, forPlayer, lew, lewDefense);
  assert.equal(playerRoll.data.rollerId, await player.evaluate(() => game.user.id));
  await assertControl(player, kaelen.tokenId);
  assert.deepEqual(errors, []);
  console.log("PASS companion targeting, ambiguous target rejection, and exact defense damage.");
} catch (error) {
  if (gm) console.error("DA errors:", await gm.evaluate(() => globalThis.__companionNotifications).catch(() => []));
  if (player) console.error("Player errors:", await player.evaluate(() => globalThis.__companionNotifications).catch(() => []));
  throw error;
} finally {
  try {
    await player?.close();
    await gm?.evaluate(async ({ key, system }) => {
      const state = globalThis[key];
      if (!state) return;
      const cleanupErrors = [];
      const clean = async operation => {
        try { await operation(); }
        catch (error) { cleanupErrors.push(error.message); }
      };
      if (state.oldScene) await clean(() => game.scenes.get(state.oldScene)?.activate());
      const ids = Object.values(state.actors);
      const scenePrefix = `Scene.${state.sceneId}.Token.`;
      const isFixtureUuid = uuid => ids.some(id => uuid === `Actor.${id}`) || uuid?.startsWith(scenePrefix);
      const fixtureMessages = game.messages.filter(message => {
        if (state.initialMessages.includes(message.id)) return false;
        return ids.includes(message.speaker?.actor) ||
          message.getFlag(system, "explicitDamageResult")?.applied?.some(result => isFixtureUuid(result.actorUuid)) ||
          ["attackCard", "creatureAction", "roll", "nativeWorkshopRequest"].some(flag => isFixtureUuid(message.getFlag(system, flag)?.actorUuid));
      }).map(message => message.id);
      if (fixtureMessages.length) await clean(() => ChatMessage.deleteDocuments(fixtureMessages));
      if (state.sceneId) await clean(() => game.scenes.get(state.sceneId)?.delete());
      if (state.userId) await clean(() => game.users.get(state.userId)?.delete());
      if (ids.length) await clean(() => Actor.deleteDocuments(ids));
      if (cleanupErrors.length) throw new Error(cleanupErrors.join(", "));
    }, { key: fixtureKey, system });
  } catch (error) {
    console.error("Companion fixture cleanup:", error.message);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}
