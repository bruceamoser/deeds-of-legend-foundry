import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
const root = resolve("dist/workshop"),
  prefix = "/heroes-of-legend-foundry/";
const types = {
  ".html": "text/html",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".webp": "image/webp",
  ".ttf": "font/ttf",
};
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (!url.pathname.startsWith(prefix)) throw new Error("wrong base path");
    const file = resolve(
      root,
      url.pathname.slice(prefix.length) || "index.html",
    );
    if (!file.startsWith(root + "/")) throw new Error("invalid path");
    res.setHeader(
      "Content-Type",
      types[extname(file)] ?? "application/octet-stream",
    );
    res.end(await readFile(file));
  } catch {
    res.statusCode = 404;
    res.end("Not found");
  }
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1050 } });
const failures = [];
page.on("pageerror", (e) => failures.push(e.message));
page.on("response", (r) => {
  if (r.status() >= 400) failures.push(`${r.status()} ${r.url()}`);
});
page.on("dialog", (d) => d.accept());
const output = resolve("test-results/chat");
await mkdir(output, { recursive: true });
const base = `http://127.0.0.1:${server.address().port}${prefix}`;
try {
  // A request must not appear before its shared defense controller is ready.
  await page.route("**/data/example.json", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    await route.continue();
  });
  await page.goto(base + "chat.html");
  await page.locator('.chat-log [data-chat-kind="request"]').waitFor();
  assert.equal(await page.locator(".sheet-links a").count(), 7);
  const request = page.locator('.chat-log [data-chat-kind="request"]').first();
  assert.match(await request.innerText(), /Goblin Scrapper/);
  assert.match(await request.innerText(), /Agility defense/);
  assert.deepEqual(
    await request.locator(".hol-chat-outcomes td").allTextContents(),
    ["5", "3", "2"],
  );
  assert.equal(await request.locator(".hol-chat-targets span").count(), 2);
  assert.equal(await request.getByRole("combobox").count(), 0);
  const player = page.locator('.chat-log [data-chat-kind="ability"]').first();
  assert.equal(await player.locator(".kept").count(), 3);
  assert.equal(await player.locator(".discarded").count(), 1);
  assert.match(
    await player.locator(".hol-chat-effect").innerText(),
    /6 physical damage\. You may move 1 square after the attack\./,
  );
  assert.equal(await player.locator("[data-chat-defend]").count(), 0);
  await page.screenshot({ path: `${output}/chat-desktop.png` });
  for (let attempt = 0; attempt < 2; attempt++) {
    await request.getByRole("button", { name: "Defend", exact: true }).click();
    assert.equal(
      await page.getByLabel("Roll attribute", { exact: true }).inputValue(),
      "agility",
    );
    await page.getByRole("button", { name: "3 Banes", exact: true }).click();
    await page.evaluate(() => {
      globalThis.originalChatDice = crypto.getRandomValues;
      crypto.getRandomValues = (a) => {
        a[0] = 2;
        return a;
      };
    });
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Roll", exact: true })
      .click();
    await page.evaluate(() => {
      crypto.getRandomValues = globalThis.originalChatDice;
    });
    assert.equal(
      await page.locator('.chat-log [data-chat-kind="defense"]').count(),
      attempt + 2,
    );
    const result = page.locator('.chat-log [data-chat-kind="defense"]').last();
    assert.equal(await result.locator(".kept").count(), 3);
    assert.equal(await result.locator(".discarded").count(), 3);
    assert.match(await result.innerText(), /Standard defense/);
    assert.match(
      await result.locator(".hol-chat-effect").innerText(),
      /3 physical damage before resistance/,
    );
    assert(
      await request
        .getByRole("button", { name: "Defend", exact: true })
        .isEnabled(),
    );
  }
  await page.getByRole("button", { name: "Healing", exact: true }).click();
  const healing = page.locator('.chat-log [data-chat-kind="Healing"]').last();
  assert.match(await healing.innerText(), /Restore 6 HP/);
  assert.match(await healing.innerText(), /Empty/);
  assert.match(await healing.innerText(), /Final dose/);
  await page.getByRole("button", { name: "Supply", exact: true }).click();
  assert.match(
    await page.locator('.chat-log [data-chat-kind="Supply"]').innerText(),
    /Supply d8 → d6/,
  );
  for (const [name, natural, tier] of [
    ["Natural 666", "additional benefit", "Strong"],
    ["Natural 111", "complication", "Weak"],
  ]) {
    await page.getByRole("button", { name, exact: true }).click();
    const card = page.locator('.chat-log [data-chat-kind="attribute"]').last();
    assert.match(
      await card.locator(".hol-chat-natural").innerText(),
      new RegExp(natural),
    );
    assert.match(
      await card.locator(".hol-chat-verdict").innerText(),
      new RegExp(tier),
    );
  }
  await page
    .getByRole("button", { name: "Reset examples", exact: true })
    .click();
  for (const width of [760, 390, 320]) {
    await page.setViewportSize({ width, height: 850 });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    assert(
      await page.evaluate(
        () => document.documentElement.scrollHeight <= innerHeight + 2,
      ),
    );
    assert(
      await page
        .locator(".chat-log")
        .evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
    );
    assert(
      await request.evaluate((e) => e.getBoundingClientRect().width <= 360),
    );
    await page.screenshot({ path: `${output}/chat-${width}.png` });
  }
  // Force the renderer to fit a sidebar narrower than the default chat card.
  const longNames = await page.evaluate(async () => {
    const { attackCard, rollCard } = await import("./chat-cards.mjs");
    const actor = "OverlongActor".repeat(14), title = "OverlongAttack".repeat(14), target = "OverlongTarget".repeat(14);
    const portrait = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
    const container = document.createElement("aside");
    container.className = "chat-layout-probe";
    container.innerHTML = attackCard({
      actor, portrait, action: { name: title, defense: { sourceText: "Agility" }, outcomes: { weak: 5, standard: 3, strong: 2 } },
      target, suggestions: [target],
    }) + rollCard({
      actor, title, target, portrait, mode: "ability", attribute: "knowledge",
      roll: { faces: [1, 2, 3], retainedIndices: [0, 1, 2], plan: { net: 0, count: 3, attribute: 0 }, result: { tier: "weak", total: 6, natural: "none" } },
    });
    document.querySelector(".chat-log").append(container);
    return { actor, title, target };
  });
  const narrow = page.locator(".chat-layout-probe");
  for (const width of [240, 280, 330]) {
    await page.setViewportSize({ width: 420, height: 950 });
    await narrow.evaluate((element, width) => { element.style.width = `${width}px`; }, width);
    const fits = await narrow.evaluate((container, names) => {
      const selectors = [".hol-chat-header small", ".hol-chat-header h3", ".hol-chat-description", ".hol-chat-targets span", ".hol-chat-bar b"];
      return [...container.querySelectorAll(selectors.join(","))].every(text => {
        const range = document.createRange();
        range.selectNodeContents(text);
        const rects = [...range.getClientRects()];
        const bounds = text.closest(".hol-chat-card").getBoundingClientRect();
        return Object.values(names).some(name => text.textContent.includes(name)) &&
          new Set(rects.map(rect => rect.top)).size > 1 &&
          rects.every(rect => rect.left >= bounds.left && rect.right <= bounds.right);
      }) && [...container.querySelectorAll(".hol-chat-header img")].every(image => image.getBoundingClientRect().width === 31);
    }, longNames);
    assert(fits, `Chat names and portrait fit ${width}px cards without clipping`);
    await narrow.screenshot({ path: `${output}/chat-long-names-${width}.png` });
  }
  await narrow.evaluate((element) => element.remove());
  // All public text, including incoming creature names and effect prose, is escaped.
  await page.evaluate(async () => {
    const { resourceCard } = await import("./chat-cards.mjs");
    document.querySelector(".chat-log").insertAdjacentHTML(
      "beforeend",
      resourceCard({
        actor: "<img src=x onerror=alert(1)>",
        title: "<script>bad</script>",
        kind: "Supply",
        effect: "<b>Text</b>",
      }),
    );
  });
  assert.equal(
    await page.locator(".chat-log img[onerror], .chat-log script").count(),
    0,
  );
  assert.match(
    await page.locator(".chat-log .hol-chat-card").last().innerText(),
    /<b>Text<\/b>/,
  );
  assert.deepEqual(failures, []);
  console.log(
    "PASS chat cards: pinned defense outcomes, multiple suggestions, repeat Defend, six-die duplicate-face retention, player effects, healing final dose, supply, naturals, escaping, 760/390/320px layouts and unbroken names in 240/280/330px cards; zero browser errors.",
  );
} catch (e) {
  await page.screenshot({ path: `${output}/failure.png`, fullPage: true });
  console.error("Browser errors:", failures);
  throw e;
} finally {
  await browser.close();
  await new Promise((done) => server.close(done));
}
