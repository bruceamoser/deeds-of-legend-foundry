import assert from "node:assert/strict";
import {chromium} from "playwright";
import {selectTestUser} from "./helpers/login.mjs";

const url = process.env.HOL_TEST_URL;
assert(["localhost", "127.0.0.1"].includes(new URL(url).hostname));
assert.equal(process.env.HOL_TEST_ISOLATED_WORLD, "1");
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(new URL("/join", url).href);
  await selectTestUser(page, process.env.HOL_TEST_GM ?? "Gamemaster");
  await page.locator('button[name="join"]').click();
  await page.waitForFunction(() => globalThis.game?.ready);
  // Known dice order also exercises the keep-highest/lowest reranking in Foundry itself.
  const profiles = [
    [0, 0, [4, 3, 2]], [1, 0, [1, 3, 4, 6]], [0, 1, [6, 3, 1, 4]],
    [2, 0, [2, 5, 3, 1, 4]], [0, 2, [2, 5, 3, 1, 4]],
    [3, 0, [1, 3, 2, 6, 5, 4]], [0, 3, [6, 3, 1, 4, 2, 5]],
    [7, 1, [6, 1, 6, 4, 6, 2]], [1, 7, [1, 6, 1, 5, 1, 4]], [2, 2, [3, 5, 6]],
    [0, 0, [2, 4, 2]], [0, 0, [6, 4, 5]],
  ];
  const results = await page.evaluate(async profiles => {
    const pack = game.packs.get("svellheim-deeds-of-legend.campaign-actors");
    const row = (await pack.getIndex()).find(entry => entry.name.includes("“Lew”"));
    const actor = await pack.getDocument(row._id);
    const {evaluatePreparedRoll} = await import("/systems/heroes-of-legend/services/roll.mjs");
    const {rollBasis} = await import("/systems/heroes-of-legend/services/roll-preparation.mjs");
    const original = CONFIG.Dice.randomUniform, results = [];
    try {
      for (const key of Object.keys(actor.system.attributes)) {
        const basis = rollBasis(actor, key);
        for (const [boons, banes, faces] of profiles) {
          let i = 0;
          CONFIG.Dice.randomUniform = () => 1 - ((faces[i++] ?? 3) - 0.5) / 6;
          const {roll, snapshot} = await evaluatePreparedRoll(actor, basis, {boons, banes});
          results.push({key, boons, banes, faces, attribute:snapshot.attribute, dice:snapshot.dice,
            nativeTotal:roll.total, tier:snapshot.tier, total:snapshot.total, natural:snapshot.natural});
        }
      }
    } finally { CONFIG.Dice.randomUniform = original; }
    return results;
  }, profiles);
  const attributes = {brawn:-1, fortitude:1, agility:1, guile:2, knowledge:1, reason:-1};
  const totals = new Set();
  for (const r of results) {
    const net = Math.max(-3, Math.min(3, r.boons-r.banes));
    const sorted = r.faces.toSorted((a,b) => a-b);
    const kept = net > 0 ? sorted.slice(-3) : sorted.slice(0,3);
    const total = kept.reduce((a,b) => a+b, attributes[r.key]);
    assert.equal(r.attribute, attributes[r.key]);
    assert.equal(r.dice.length, 3 + Math.abs(net));
    assert.deepEqual(r.dice.map(d=>d.face), r.faces);
    assert.deepEqual(r.dice.filter(d=>d.kept).map(d=>d.face).sort((a,b)=>a-b), kept);
    assert.equal(r.nativeTotal, total);
    assert.equal(r.total, total);
    const natural = kept[0] === 6 ? "critical" : kept[2] === 1 ? "fumble" : "none";
    assert.equal(r.natural, natural);
    assert.equal(r.tier, natural==="critical" ? "strong" : natural==="fumble" ? "weak"
      : total < 9 ? "weak" : total < 15 ? "standard" : "strong");
    totals.add(total);
  }
  assert.equal(results.length, 72);
  for (const boundary of [8,9,14,15]) assert(totals.has(boundary));
  console.log("72 native rolls matched the book across all six attributes, all seven net dice pools, cancellation, caps, retained triples and the 8/9/14/15 boundaries.");
} finally {
  await browser.close();
}
