import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { combatantRow, showCombatTracker } from "./helpers/combat-tracker.mjs";
import { selectTestUser } from "./helpers/login.mjs";

const { HOL_TEST_URL: url, HOL_TEST_GM: gmName = "Gamemaster" } = process.env;
if (!url || !["localhost", "127.0.0.1"].includes(new URL(url).hostname) ||
    process.env.HOL_TEST_ALLOW_WRITES !== "1" || process.env.HOL_TEST_ISOLATED_WORLD !== "1" ||
    process.env.HOL_NATIVE_RUNTIME_LEASE !== "gameplay") {
  throw new Error("Use a disposable localhost Foundry world with the gameplay lease and Svellheim module.");
}

const output = "test-results/multiplayer-combat";
await mkdir(output, { recursive: true });
const builds = Object.fromEntries(await Promise.all(
  ["fighter", "sorcerer", "ranger"].map(async name => [
    name, JSON.parse(await readFile(`Build-Offs/revised/builds/${name}-level-3.hol.json`)),
  ]),
));
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const evidence = { rounds: [], errors: [], cleanup: null };
const clients = [];
const scope = "heroes-of-legend";
let gm, fixture;

async function join(name) {
  const page = await browser.newPage({ viewport: { width: 1500, height: 1050 } });
  clients.push(page);
  page.setDefaultTimeout(15000);
  page.on("pageerror", error => evidence.errors.push(`${name}: ${error.message}`));
  await page.addInitScript(() => localStorage.setItem("core.maxFPS", "10"));
  await page.goto(new URL("/join", url).href);
  await selectTestUser(page, name);
  await page.locator("button[name=join]").click();
  await page.waitForFunction(() => globalThis.game?.ready && canvas.ready, null, { timeout: 60000 });
  await page.evaluate(() => {
    foundry.nue.Tour.activeTour?.exit();
    globalThis.__combatErrors = [];
    const notify = ui.notifications.error.bind(ui.notifications);
    ui.notifications.error = (message, ...options) => {
      globalThis.__combatErrors.push(String(message));
      return notify(message, ...options);
    };
  });
  await page.addStyleTag({ content: "#notifications { pointer-events: none; }" });
  return page;
}

async function setup() {
  return gm.evaluate(async ({ builds, scope }) => {
    const campaign = game.packs.get("svellheim-deeds-of-legend.campaign-actors");
    const bestiary = game.packs.get(`${scope}.creatures`);
    if (!campaign || !bestiary) throw new Error("The isolated world needs both campaign Actors and the current bestiary.");
    const state = globalThis.__multiplayerCombat = {
      actors: {}, users: [], roles: {}, scene: null, combat: null, previousScene: game.scenes.active?.id,
      initialMessages: game.messages.map(message => message.id),
      ammunitionTracking: game.settings.get(scope, "trackConsumable-ammunition"),
    };
    const names = { solo: `Combat solo ${foundry.utils.randomID(5)}`, double: `Combat pair ${foundry.utils.randomID(5)}` };
    const users = await User.createDocuments(Object.values(names).map(name => ({
      name, role: CONST.USER_ROLES.PLAYER,
    })));
    state.users.push(...users.map(user => user.id));
    const solo = users.find(user => user.name === names.solo);
    const double = users.find(user => user.name === names.double);
    state.names = names;
    const owners = { fighter: solo, sorcerer: double, ranger: double };
    for (const [key, portable] of Object.entries(builds)) {
      portable.draft.name = `Combat ${key}`;
      portable.draft.play = { favorites: {
        abilities: [{ fighter: "ability-basic-melee", sorcerer: "spell:flame:3", ranger: "ability-basic-ranged" }[key]],
        items: [],
      } };
      const actor = await Actor.create({
        name: portable.draft.name, type: "character", ownership: { default: 2, [owners[key].id]: 3 },
      });
      state.actors[key] = actor.id;
      await actor.importFromJSON(JSON.stringify(portable));
      const weaponId = { fighter: "item-ordinary-melee-weapon", ranger: "item-ordinary-ranged-weapon" }[key];
      const weapon = actor.items.find(item => item.system.catalogId === weaponId);
      if (weapon) await weapon.update({ "system.held": true, "system.carried": true });
    }
    const ranger = game.actors.get(state.actors.ranger);
    const bow = ranger.items.find(item => item.system.catalogId === "item-ordinary-ranged-weapon");
    const ammo = ranger.items.find(item => item.system.catalogId === "item-ammunition-bundle");
    await bow.setFlag(scope, "ammunitionItemId", ammo.id);
    await ammo.update({ "system.inventoryDie": 8 });
    state.ammunition = ammo.id;
    await game.settings.set(scope, "trackConsumable-ammunition", true);
    await solo.update({ character: state.actors.fighter });
    await double.update({ character: state.actors.sorcerer });
    for (const [key, id] of [["lew", "a92aa1898016be9b"], ["kaelen", "5cd5d729b85dd018"]]) {
      const actor = await game.actors.importFromCompendium(campaign, id, {}, { keepId: false, renderSheet: false });
      state.actors[key] = actor.id;
      if (!actor.getFlag(scope, "npc")?.enabled) throw new Error(`${actor.name} needs the imported NPC mode.`);
      await actor.update({ "ownership.default": 2 });
    }
    const creatures = await bestiary.getDocuments();
    for (const [key, catalogId] of [["guard", "creature-barrow-guard"], ["wolf", "creature-dire-wolf"]]) {
      const data = creatures.find(actor => actor.getFlag(scope, "catalogId") === catalogId).toObject();
      delete data._id;
      data.ownership = { default: 2 };
      const actor = await Actor.create(data);
      state.actors[key] = actor.id;
    }
    const positions = {
      fighter: [200, 200], guard: [300, 200], sorcerer: [300, 300], wolf: [200, 300],
      ranger: [400, 200], lew: [100, 300], kaelen: [100, 200],
    };
    const scene = await Scene.create({
      name: "Multiplayer combat check", width: 900, height: 700, padding: 0, tokenVision: false,
      grid: { type: 1, size: 100 },
      tokens: Object.entries(positions).map(([key, [x, y]]) => ({
        name: game.actors.get(state.actors[key]).name, actorId: state.actors[key], actorLink: true, x, y,
      })),
    });
    state.scene = scene.id;
    await scene.activate();
    await scene.view();
    const combat = await Combat.create({ name: "Multiplayer combat check", active: true, scene: scene.id });
    state.combat = combat.id;
    const combatants = await combat.createEmbeddedDocuments("Combatant", Object.entries(positions).map(([key]) => ({
      actorId: state.actors[key], tokenId: scene.tokens.find(token => token.actorId === state.actors[key]).id,
      sceneId: scene.id, flags: { [scope]: { side: ["fighter", "sorcerer", "ranger", "lew"].includes(key) ? "players" : "opposition" } },
    })));
    for (const [key, id] of Object.entries(state.actors)) {
      const actor = game.actors.get(id);
      const token = scene.tokens.find(token => token.actorId === id);
      state.roles[key] = {
        id, actorUuid: actor.uuid, name: actor.name, token: token.id, tokenUuid: token.uuid,
        participant: combatants.find(combatant => combatant.actorId === id).id,
      };
    }
    return state;
  }, { builds, scope });
}

async function encounter(page, criteria) {
  await page.waitForFunction(({ scope, combat, criteria }) => {
    const data = game.combats.get(combat)?.getFlag(scope, "encounter");
    return data && Object.entries(criteria).every(([name, value]) => data[name] === value);
  }, { scope, combat: fixture.combat, criteria });
}

async function state(page) {
  return page.evaluate(({ fixture, scope }) => {
    const combat = game.combats.get(fixture.combat);
    const data = combat?.getFlag(scope, "encounter");
    return {
      round: data?.round ?? null, current: data?.current ?? null, nextSide: data?.nextSide ?? null,
      nativeRound: combat?.round ?? null, nativeCurrent: combat?.combatant?.id ?? null,
      acted: data?.acted ?? [], budgets: data?.budgets ?? {},
      resources: Object.fromEntries(Object.entries(fixture.roles).map(([key, { id }]) => {
        const actor = game.actors.get(id);
        return [key, {
          hp: actor.system.health.value, sp: actor.system.sp.value,
          ...(key === "ranger" ? { ammunition: actor.items.get(fixture.ammunition).system.inventoryDie } : {}),
        }];
      })),
    };
  }, { fixture, scope });
}

async function agree() {
  const authoritative = await state(gm);
  assert.equal(authoritative.nativeRound, authoritative.round);
  assert.equal(authoritative.nativeCurrent, authoritative.current);
  for (const page of clients.slice(1)) {
    await page.waitForFunction(({ scope, fixture, expected }) => {
      const combat = game.combats.get(fixture.combat);
      const data = combat?.getFlag(scope, "encounter");
      return (data?.round ?? null) === expected.round &&
        (data?.current ?? null) === expected.current &&
        (combat?.round ?? null) === expected.nativeRound &&
        (combat?.combatant?.id ?? null) === expected.nativeCurrent &&
        JSON.stringify(data?.budgets ?? {}) === JSON.stringify(expected.budgets) &&
        Object.entries(expected.resources).every(([key, expected]) => {
          const actor = game.actors.get(fixture.roles[key].id);
          return actor?.system.health.value === expected.hp && actor?.system.sp.value === expected.sp &&
            (key !== "ranger" || actor.items.get(fixture.ammunition).system.inventoryDie === expected.ammunition);
        });
    }, { scope, fixture, expected: authoritative });
    assert.deepEqual(await state(page), authoritative);
  }
  return authoritative;
}

async function focus(page, actor, target = null) {
  await page.evaluate(async ({ actor, target }) => {
    canvas.tokens.get(actor.token).control({ releaseOthers: true });
    for (const token of [...game.user.targets]) await token.setTarget(false);
    if (target) await canvas.tokens.get(target.token).setTarget(true, { releaseOthers: true });
  }, { actor, target });
}

async function withSheet(page, key, action) {
  const id = fixture.roles[key].id;
  await page.evaluate(async id => {
    const sheet = game.actors.get(id).sheet;
    await sheet.render({ force: true });
    await sheet.mountReady;
  }, id);
  try { return await action(); }
  finally { await page.evaluate(id => game.actors.get(id).sheet.close(), id); }
}

async function messageIds(page) {
  return page.evaluate(() => game.messages.map(message => message.id));
}

async function waitCard(page, field, prop, value, before) {
  const handle = await page.waitForFunction(({ scope, field, prop, value, before }) => {
    const message = game.messages.find(entry => !before.includes(entry.id) && entry.getFlag(scope, field)?.[prop] === value);
    if (!message) return false;
    return { id: message.id, pageUser: game.user.name, author: message.author.name, roll: message.getFlag(scope, field), totals: message.rolls.map(roll => roll.total) };
  }, { scope, field, prop, value, before });
  return handle.jsonValue();
}

async function chat(page, id) {
  await page.evaluate(async () => {
    await ui.sidebar.expand();
    await ui.sidebar.changeTab("chat", "primary");
    await ui.chat.scrollBottom?.();
  });
  const result = page.locator(`#chat [data-message-id="${id}"]`).first();
  await result.scrollIntoViewIfNeeded();
  return result;
}

async function fixedDice(page, faces, action, fallback = 3) {
  await page.evaluate(({ faces, fallback }) => {
    globalThis.__combatFixedRandom = CONFIG.Dice.randomUniform;
    let index = 0;
    CONFIG.Dice.randomUniform = () => 1 - ((faces[index++] ?? fallback) - 0.5) / 6;
  }, { faces, fallback });
  try { return await action(); }
  finally {
    await page.evaluate(() => {
      CONFIG.Dice.randomUniform = globalThis.__combatFixedRandom;
      delete globalThis.__combatFixedRandom;
    });
  }
}

function checkRoll(card, actor, { faces, attribute, boons = 0, banes = 0, damage, type, defense }) {
  const net = Math.max(-3, Math.min(3, boons - banes));
  const keep = net > 0 ? "kh3" : net < 0 ? "kl3" : "";
  const sorted = [...faces].sort((a, b) => a - b);
  const retained = net > 0 ? sorted.slice(-3) : sorted.slice(0, 3);
  const total = retained.reduce((sum, face) => sum + face, attribute);
  const tier = retained.every(face => face === 1) ? "weak" :
    retained.every(face => face === 6) ? "strong" : total <= 8 ? "weak" : total <= 14 ? "standard" : "strong";
  const result = card.roll;
  assert.equal(result.actorUuid, actor.actorUuid);
  assert.equal(result.attribute, attribute);
  assert.equal(result.boons, boons);
  assert.equal(result.banes, banes);
  if (result.formula) assert.equal(result.formula, `${3 + Math.abs(net)}d6${keep} + (${attribute})`);
  assert.deepEqual(result.dice.map(die => die.face), faces);
  assert.deepEqual([...result.retained].sort((a, b) => a - b), retained);
  assert.equal(result.total, total);
  assert.deepEqual(card.totals, [total]);
  assert.equal(result.tier, tier);
  const outcome = defense ? result.attackOutcome : result.resolvedEffects;
  assert.deepEqual(outcome.components ?? [{ type: outcome.type, amount: outcome.damage }], [{ type, amount: damage[tier] }]);
  return { rolledBy: card.author, faces, retained, total, tier, attribute, boons, banes, printedDamage: damage[tier], type };
}

async function attack(page, key, targetKey, action, specification) {
  const actor = fixture.roles[key], target = fixture.roles[targetKey];
  const before = await messageIds(page);
  await focus(page, actor, target);
  const card = await withSheet(page, key, async () => {
    const sheet = page.locator(".hol-workshop-character");
    const spell = action.startsWith("spell:");
    await sheet.getByRole("tab", { name: spell ? "Main" : "Abilities", exact: true }).click();
    await sheet.locator(`[data-action="${spell ? "cast-spell" : "open-roll"}"][data-id="${action}"]`).first().click();
    const roll = () => fixedDice(page, specification.faces, async () => {
      if (spell) {
        await sheet.getByRole("button", { name: /Cast and roll/ }).click();
      } else {
        const dialog = page.locator(".hol-roll-dialog");
        await dialog.locator("[data-roll-formula]").waitFor();
        await dialog.locator("[data-action=roll]").click();
      }
      const result = await waitCard(page, "roll", "actorUuid", actor.actorUuid, before);
      if (action === "ability-basic-ranged") {
        await page.waitForFunction(({ scope, actorId, id }) =>
          game.actors.get(actorId).getFlag(scope, "supplyActions")?.[id]?.phase === "applied",
        { scope, actorId: actor.id, id: result.id });
      }
      return result;
    }, action === "ability-basic-ranged" ? 1 : 3);
    return action === "ability-basic-ranged" && page !== gm ? fixedDice(gm, [], roll, 1) : roll();
  });
  assert.equal(card.roll.targetTokenUuid, target.tokenUuid);
  return { card, roll: { name: card.roll.ability?.name, ...checkRoll(card, actor, specification) } };
}

async function defend(attackerKey, targetKey, roller, action, specification) {
  const actor = fixture.roles[attackerKey], target = fixture.roles[targetKey];
  await focus(gm, actor, target);
  const before = await messageIds(gm);
  const incoming = await withSheet(gm, attackerKey, async () => {
    const creature = action === "npcMelee";
    const sheet = gm.locator(creature ? ".hol-creature-sheet" : ".hol-workshop-character");
    if (creature) {
      const button = sheet.locator("[data-action=npcMelee]");
      if (!await button.isVisible()) await sheet.locator("details[data-main=true] summary").click();
      await button.click();
    } else {
      const spell = action.startsWith("spell:");
      await sheet.getByRole("tab", { name: spell ? "Spellbooks" : "Abilities", exact: true }).click();
      const button = sheet.locator(`[data-action="${spell ? "cast-spell" : "open-roll"}"][data-id="${action}"]`).first();
      if (spell && !await button.isVisible()) await button.locator("xpath=ancestor::details[1]").locator("summary").first().click();
      await button.click();
    }
    return waitCard(gm, "attackCard", "actorUuid", actor.actorUuid, before);
  });
  assert.deepEqual(incoming.totals, []);
  assert.equal(incoming.roll.attackerTokenUuid, actor.tokenUuid);
  assert.deepEqual(incoming.roll.declaredDefenders, [{ tokenUuid: target.tokenUuid, actorUuid: target.actorUuid }]);
  assert.equal(incoming.roll.attributeKey, "agility");
  if (roller !== gm) await focus(roller, targetKey === "ranger" ? fixture.roles.sorcerer : target);
  const chatCard = await chat(roller, incoming.id);
  await chatCard.getByRole("button", { name: "Defend", exact: true }).click();
  const dialog = roller.locator(".hol-roll-dialog");
  await dialog.locator("[data-roll-formula]").waitFor();
  assert.match(await dialog.locator(".hol-roll-context").innerText(), new RegExp(target.name));
  assert.equal(await dialog.locator("[name=attributeKey]").inputValue(), "agility");
  assert.equal(Number(await dialog.locator("[data-roll-value]").innerText()), specification.attribute);
  const card = await fixedDice(roller, specification.faces, async () => {
    await dialog.locator("[data-action=roll]").click();
    return waitCard(roller, "roll", "attackMessageId", incoming.id, before);
  });
  assert.equal(card.roll.defenderTokenUuid, target.tokenUuid);
  return { card, roll: { name: incoming.roll.title, ...checkRoll(card, target, { ...specification, defense: true }) } };
}

async function applyDamage(targetKey, card, expected, executor = gm) {
  const before = (await state(gm)).resources;
  const visible = await chat(executor, card.id);
  await visible.getByRole("button", { name: "Apply Damage", exact: true }).click();
  await gm.waitForFunction(({ id, hp }) => game.actors.get(id).system.health.value === hp, {
    id: fixture.roles[targetKey].id, hp: before[targetKey].hp - expected,
  });
  const after = (await agree()).resources;
  assert.deepEqual(after, { ...before, [targetKey]: { ...before[targetKey], hp: before[targetKey].hp - expected } });
  return { from: before[targetKey].hp, to: after[targetKey].hp };
}

async function takeTurn(page, key, round) {
  await showCombatTracker(page, fixture.combat);
  const { participant } = fixture.roles[key];
  await combatantRow(page, participant).locator('[data-hol-tracker-action="take-turn"]').click();
  await encounter(gm, { round, current: participant });
  await agree();
}

async function finishTurn(page, key) {
  const { participant } = fixture.roles[key];
  await agree();
  await showCombatTracker(page, fixture.combat);
  await combatantRow(page, participant).locator('[data-hol-tracker-action="finish-turn"]').click();
  await encounter(gm, { current: null });
  await agree();
}

const dealt = { weak: 2, standard: 3, strong: 5 };
const received = { weak: 5, standard: 3, strong: 2 };
const weapon = (faces, attribute, bans = 0) => ({ faces, attribute, banes: bans, damage: dealt, type: "physical" });
const incoming = (faces, attribute, banes = 0, boons = 0, type = "physical") => (
  { faces, attribute, banes, boons, damage: received, type }
);

try {
  gm = await join(gmName);
  evidence.runtime = await gm.evaluate(() => ({ build: game.release.build, world: game.world.id, version: game.system.version }));
  assert.equal(evidence.runtime.build, 370);
  assert.equal(evidence.runtime.world, process.env.HOL_TEST_WORLD ?? "hol-native-325");
  fixture = await setup();
  const solo = await join(fixture.names.solo);
  const pair = await join(fixture.names.double);
  for (const client of clients) await client.waitForFunction(id => canvas.ready && canvas.scene?.id === id, fixture.scene);
  assert.deepEqual(await pair.evaluate(({ ranger, sorcerer }) => ({
    assigned: game.user.character?.id, ownRanger: game.actors.get(ranger.id).isOwner,
    ownSorcerer: game.actors.get(sorcerer.id).isOwner,
  }), fixture.roles), { assigned: fixture.roles.sorcerer.id, ownRanger: true, ownSorcerer: true });
  assert.equal(await solo.evaluate(() => game.user.character?.id), fixture.roles.fighter.id);

  await showCombatTracker(gm, fixture.combat);
  const beforeOpening = await messageIds(gm);
  await gm.locator('#combat [data-action="startCombat"], #combat [data-hol-tracker-action="opening-roll"]').first().click();
  await fixedDice(gm, [4, 4, 4], async () => {
    await gm.getByRole("button", { name: "Opening roll", exact: true }).click();
    await encounter(gm, { round: 1, current: null, nextSide: "players" });
  });
  for (const client of clients) {
    const start = await waitCard(client, "combatRequest", "kind", "start", beforeOpening);
    assert.deepEqual(start.totals, [12]);
  }
  evidence.opening = { faces: [4, 4, 4], total: 12, startingSide: (await agree()).nextSide };
  for (const round of [1, 2]) {
    const report = { round, turns: [] };
    evidence.rounds.push(report);
    const plan = [
      [solo, "fighter", "guard", "ability-basic-melee", weapon(round === 1 ? [2, 2, 2] : [4, 4, 4], 2), null, 2, 0],
      [gm, "guard", "ranger", "npcMelee", incoming([4, 4, 4, 6], 2, 1), pair, 0, 0],
      [pair, "sorcerer", "guard", "spell:flame:3", { ...weapon([5, 5, 5], 1), type: "fire" }, null, 0, 1],
      round === 1
        ? [gm, "wolf", "fighter", "npcMelee", incoming([5, 5, 5, 6], 0, 1), solo, 1, 0]
        : [gm, "wolf", "sorcerer", "npcMelee", incoming([4, 4, 4, 6], 1, 1), pair, 0, 0],
      [pair, "ranger", "guard", "ability-basic-ranged", weapon([4, 4, 4], 2), null, 2, 0],
      [gm, "kaelen", "lew", "spell:flame:1", incoming([4, 4, 4], 1, 0, 0, "fire"), gm, 0, 0],
      round === 1
        ? [gm, "lew", "wolf", "ability-basic-melee", incoming([4, 4, 4, 5], 2, 0, 1), gm, 0, 0]
        : [gm, "lew", "kaelen", "ability-basic-melee", incoming([5, 5, 5], 0), gm, 0, 0],
    ];
    for (const [page, attacker, target, action, specification, roller, resistance, spCost] of plan) {
      console.log(`Round ${round}: ${attacker} → ${target} (${action})`);
      await takeTurn(page, attacker, round);
      const before = (await state(gm)).resources;
      const { card, roll } = roller
        ? await defend(attacker, target, roller, action, specification)
        : await attack(page, attacker, target, action, specification);
      const hp = await applyDamage(target, card, Math.max(1, roll.printedDamage - resistance), roller ?? gm);
      const sp = (await state(gm)).resources[attacker].sp;
      assert.equal(sp, before[attacker].sp - spCost);
      const after = await agree();
      assert.equal(after.current, fixture.roles[attacker].participant);
      assert.deepEqual(after.budgets, {});
      if (attacker === "ranger") {
        const beforeDie = before.ranger.ammunition;
        assert.equal(after.resources.ranger.ammunition, { 8: 6, 6: 4, 4: 0 }[beforeDie]);
      }
      const entry = {
        attacker: fixture.roles[attacker].name, actionId: action, target: fixture.roles[target].name,
        actedBy: await page.evaluate(() => game.user.name), ...roll, resistance, hp, sp: { from: before[attacker].sp, to: sp },
        ...(attacker === "ranger" ? { ammunition: { from: before.ranger.ammunition, to: after.resources.ranger.ammunition } } : {}),
      };
      report.turns.push(entry);
      console.log(JSON.stringify({ round, ...entry }));
      if (round === 1 && attacker === "fighter") {
        const extra = await attack(solo, "fighter", "guard", "ability-basic-melee", weapon([4, 4, 4], 2));
        const secondHp = await applyDamage("guard", extra.card, 1);
        const offTurn = await attack(pair, "ranger", "guard", "ability-basic-ranged", weapon([2, 2, 2], 2));
        const offTurnHp = await applyDamage("guard", offTurn.card, 1);
        const afterOffTurn = await agree();
        assert.equal(afterOffTurn.current, fixture.roles.fighter.participant);
        assert.deepEqual(afterOffTurn.budgets, {});
        assert.equal(afterOffTurn.resources.ranger.ammunition, 6);
        report.extra = [
          { attacker: fixture.roles.fighter.name, ...extra.roll, hp: secondHp },
          { attacker: fixture.roles.ranger.name, ...offTurn.roll, hp: offTurnHp, ammunition: { from: 8, to: 6 } },
        ];
        console.log(JSON.stringify({ round, onTurnAndOffTurn: report.extra }));
      }
      await finishTurn(page, attacker);
    }
    await encounter(gm, { round: round + 1, current: null, nextSide: "players" });
    report.synchronized = await agree();
  }
  await showCombatTracker(gm, fixture.combat);
  await gm.locator('#combat [data-action="endCombat"]').click();
  await gm.getByRole("button", { name: "Yes", exact: true }).click();
  for (const client of clients) await client.waitForFunction(id => !game.combats.has(id), fixture.combat);
  evidence.ended = await agree();
  assert.deepEqual(evidence.errors, []);
  for (const client of clients) assert.deepEqual(await client.evaluate(() => globalThis.__combatErrors), []);
} catch (error) {
  evidence.failure = error.message;
  evidence.notifications = await Promise.all(clients.map(client => client.evaluate(() => ({
    user: globalThis.game?.user?.name, errors: globalThis.__combatErrors,
  })).catch(() => null)));
  if (gm) await gm.screenshot({ path: `${output}/failure.png` }).catch(() => {});
  throw error;
} finally {
  for (const client of clients.slice(1)) await client.context().close();
  try {
    if (gm) evidence.cleanup = await gm.evaluate(async () => {
      const state = globalThis.__multiplayerCombat;
      if (!state) return null;
      if (game.combats.has(state.combat)) await game.combats.get(state.combat).delete();
      if (game.scenes.has(state.previousScene)) await game.scenes.get(state.previousScene).activate();
      if (game.scenes.has(state.scene)) await game.scenes.get(state.scene).delete();
      const messages = game.messages.filter(message => !state.initialMessages.includes(message.id)).map(message => message.id);
      if (messages.length) await ChatMessage.deleteDocuments(messages);
      await game.settings.set("heroes-of-legend", "trackConsumable-ammunition", state.ammunitionTracking);
      await Actor.deleteDocuments(Object.values(state.actors));
      await User.deleteDocuments(state.users);
      if (game.combats.has(state.combat) || game.scenes.has(state.scene) ||
          Object.values(state.actors).some(id => game.actors.has(id)) ||
          state.users.some(id => game.users.has(id)) || messages.some(id => game.messages.has(id))) {
        throw new Error("Some combat fixtures remained after cleanup.");
      }
      return { actors: Object.keys(state.actors).length, users: state.users.length, messages: messages.length };
    });
  } catch (error) {
    evidence.cleanupError = error.message;
    process.exitCode = 1;
  }
  await writeFile(`${output}/evidence.json`, JSON.stringify(evidence, null, 2) + "\n");
  await browser.close();
}
console.log("Three Foundry 14.370 clients completed two rounds and synchronized End Combat.");
