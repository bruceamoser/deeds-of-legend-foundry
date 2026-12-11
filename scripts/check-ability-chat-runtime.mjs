import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { selectTestUser } from "./helpers/login.mjs";

const url = process.env.HOL_TEST_URL;
if (!url || !["localhost", "127.0.0.1"].includes(new URL(url).hostname) ||
    process.env.HOL_TEST_ALLOW_WRITES !== "1" || process.env.HOL_TEST_ISOLATED_WORLD !== "1") {
  throw new Error("Explicit isolated localhost world required.");
}

const output = "test-results/ability-chat";
await mkdir(output, { recursive: true });
const party = JSON.parse(await readFile("dist/workshop/data/party.json"));
const portable = {
  format: "heroes-of-legend-character",
  schemaVersion: 7,
  draft: party.find(hero => hero.id === "borin-bridgekeeper").draft,
};
const names = {
  actor: "TableName".repeat(19),
  title: "LongSpectralAttack".repeat(13),
  target: "LongTargetName".repeat(17),
};

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1500, height: 1050 } });
const pageErrors = [], cleanupErrors = [];
const evidence = {};
let actorId, messageId;
page.on("pageerror", error => pageErrors.push(error.message));
try {
  await page.goto(new URL("/join", url).href);
  if (new URL(page.url()).pathname === "/join") {
    await selectTestUser(page, process.env.HOL_TEST_GM ?? "Gamemaster");
    await page.locator('button[name="join"]').click();
  }
  await page.waitForFunction(() => globalThis.game?.ready, null, { timeout: 60000 });
  await page.evaluate(() => foundry.nue.Tour.activeTour?.exit());
  evidence.foundry = await page.evaluate(() => game.release.version);

  actorId = await page.evaluate(async () => (await Actor.create({ name: "Ability timing probe", type: "character" })).id);
  await page.evaluate(async ({ actorId, portable }) => {
    const actor = game.actors.get(actorId);
    await actor.importFromJSON(JSON.stringify(portable));
    await actor.sheet.render({ force: true });
    actor.sheet.setPosition({ width: 860, height: 760 });
  }, { actorId, portable });
  const sheet = page.locator(".hol-workshop-character");
  const panel = sheet.locator("#panel");
  await sheet.getByRole("tab", { name: "Abilities", exact: true }).click();
  const groups = panel.locator("#results > section");
  evidence.groups = await groups.evaluateAll(sections => sections.map(section => ({
    timing: section.getAttribute("aria-label"),
    rows: [...section.querySelectorAll("[data-action-row]")].map(row => ({
      id: row.dataset.actionRow,
      name: row.querySelector(".action-name .table-link").textContent,
    })),
  })));
  assert.deepEqual(evidence.groups.map(group => group.timing), ["Main Action", "Maneuver", "Reaction", "Movement", "Passive"]);
  assert(evidence.groups.every(group => {
    const labels = group.rows.map(row => row.name);
    return labels.every((label, index) => index === 0 || labels[index - 1].localeCompare(label, "en") <= 0);
  }));
  await expect(panel.locator('[data-action-row="ability-convert-an-action"]')).toHaveCount(1);
  await sheet.screenshot({ path: `${output}/native-abilities-all.png` });
  const passive = sheet.getByRole("region", { name: "Passive", exact: true });
  const armor = passive.locator('[data-action-row="armor:harness:1"]');
  await armor.getByRole("button", { name: /^Expand / }).click();
  const details = passive.locator('[data-detail-id="armor:harness:1"]');
  await expect(details).toBeVisible();
  await expect(armor.locator('[data-action="favorite"]')).toBeVisible();
  await panel.getByRole("button", { name: "Learned", exact: true }).click();
  await panel.getByRole("searchbox", { name: "Search abilities" }).fill((await armor.locator(".action-name .table-link").textContent()).trim());
  const updatedHp = await page.evaluate(async id => {
    const actor = game.actors.get(id);
    const oldHp = actor.system.health.value;
    await actor.update({ "system.health.value": oldHp - 1 });
    await actor.sheet.controller.settle();
    return oldHp - 1;
  }, actorId);
  await expect(sheet.getByRole("spinbutton", { name: "Current HP" })).toHaveValue(String(updatedHp));
  await expect(sheet.getByRole("tab", { name: "Abilities", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(panel.getByRole("button", { name: "Learned", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(details).toBeVisible();
  await expect(panel.locator('[data-action-row="ability-basic-melee"]')).toHaveCount(0);
  assert(await panel.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
  await sheet.screenshot({ path: `${output}/native-abilities.png` });

  messageId = await page.evaluate(async ({ actorId, names }) => {
    const { attackCard } = await import("/systems/heroes-of-legend/rules/chat-cards.mjs");
    const actor = game.actors.get(actorId);
    return (await ChatMessage.create({
      speaker: { ...ChatMessage.getSpeaker({ actor }), alias: names.actor },
      content: attackCard({
        actor: names.actor, portrait: actor.img,
        action: { name: names.title, defense: { sourceText: "Agility" }, outcomes: { weak: 5, standard: 3, strong: 2 } },
        target: names.target, suggestions: [names.target],
      }),
    })).id;
  }, { actorId, names });
  await page.evaluate(async id => game.actors.get(id).sheet.close(), actorId);
  await page.evaluate(() => { ui.sidebar.expand(); ui.sidebar.activateTab("chat"); });
  const chat = page.locator(`#chat .chat-message[data-message-id="${messageId}"]`);
  await expect(chat).toBeVisible();
  evidence.chatWidths = [];
  for (const width of [260, 330]) {
    const override = await page.addStyleTag({ content: `#sidebar { --sidebar-width: ${width}px; } #chat .chat-log { width: ${width}px; max-width: 100%; }` });
    await chat.scrollIntoViewIfNeeded();
    const metrics = await chat.evaluate((message, names) => {
      const card = message.querySelector(".hol-chat-card");
      const metadata = message.querySelector(".message-metadata");
      const outside = message.getBoundingClientRect();
      const inside = card.getBoundingClientRect();
      const alias = message.querySelector(".message-sender");
      const labels = [
        [alias, names.actor, outside],
        [card.querySelector(".hol-chat-header small"), names.actor, inside],
        [card.querySelector(".hol-chat-header h3"), names.title, inside],
        [card.querySelector(".hol-chat-targets span"), names.target, inside],
      ].map(([node, name, bounds]) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        const fragments = [...range.getClientRects()];
        return {
          present: node.textContent.includes(name),
          lines: new Set(fragments.map(fragment => fragment.top)).size,
          fits: fragments.every(fragment => fragment.left >= bounds.left && fragment.right <= bounds.right),
        };
      });
      const metadataBounds = metadata.getBoundingClientRect();
      return {
        width: outside.width, labels,
        metadataFits: metadataBounds.width > 0 && metadataBounds.right <= outside.right &&
          alias.getBoundingClientRect().right + 5 <= metadataBounds.left,
        portraitWidth: card.querySelector(".hol-chat-header img").getBoundingClientRect().width,
      };
    }, names);
    assert(metrics.width <= width, JSON.stringify(metrics));
    assert(metrics.labels.every(label => label.present && label.fits && label.lines > 1), JSON.stringify(metrics));
    assert(metrics.metadataFits, JSON.stringify(metrics));
    assert.equal(metrics.portraitWidth, 24);
    evidence.chatWidths.push(metrics);
    await chat.screenshot({ path: `${output}/native-chat-${width}.png` });
    await override.evaluate(element => element.remove());
  }
  assert.deepEqual(pageErrors, []);
  console.info("PASS native Abilities grouping, alphabetical names, live sheet state, and long chat names at 260/330 px.");
} finally {
  if (actorId || messageId) {
    try {
      const errors = await page.evaluate(async ({ actorId, messageId }) => {
        const errors = [];
        const messages = () => game.messages.filter(message => message.id === messageId || (actorId && (
          message.speaker.actor === actorId || JSON.stringify(message.flags["heroes-of-legend"] ?? {}).includes(`Actor.${actorId}`)
        )));
        for (const doc of [...messages(), game.actors.get(actorId)].filter(Boolean)) {
          try { await doc.delete(); } catch (error) { errors.push(error.message); }
        }
        if ((actorId && game.actors.has(actorId)) || messages().length) errors.push("Probe documents remain in the world.");
        return errors;
      }, { actorId, messageId });
      cleanupErrors.push(...errors);
    } catch (error) {
      cleanupErrors.push(error.message);
    }
  }
  await writeFile(`${output}/evidence.json`, JSON.stringify({ ...evidence, pageErrors, cleanupErrors }, null, 2) + "\n");
  await browser.close();
  assert.deepEqual(cleanupErrors, []);
}
