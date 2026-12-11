import assert from "node:assert/strict";
import test from "node:test";
import { appliedChatDamage, registerDamageChatIndex } from "../src/services/damage-chat-index.mjs";
import { localizeRuleLinks, localRulePage } from "../src/services/journals.mjs";

test("damage chat reads loaded history once and tracks receipt changes through document hooks", t => {
  const hooks = new Map();
  globalThis.Hooks = { on: (name, callback) => hooks.set(name, callback) };
  const checks = [];
  function chat(id, receipt, isContentVisible = true) {
    return {
      id, receipt, isContentVisible,
      getFlag(namespace, key) {
        assert.equal(namespace, "heroes-of-legend");
        assert.equal(key, "explicitDamageResult");
        checks.push(this.id);
        return this.receipt;
      },
    };
  }
  const first = chat("first", {sourceMessageId: "roll", applied: [{name: "First target"}]});
  const second = chat("second", {sourceMessageId: "roll", applied: [{name: "Second target"}]});
  const privateResult = chat("private", {sourceMessageId: "roll", applied: [{name: "Private target"}]}, false);
  const messages = new Map([
    [first.id, first], [second.id, second], [privateResult.id, privateResult], ["ordinary", chat("ordinary")],
  ]);
  globalThis.game = {messages};
  t.after(() => { delete globalThis.game; delete globalThis.Hooks; });
  const history = t.mock.method(messages, "values");
  registerDamageChatIndex();

  assert.deepEqual(appliedChatDamage("roll").map(entry => entry.name), ["First target", "Second target"]);
  assert.deepEqual(checks.slice(0, 4), ["first", "second", "private", "ordinary"]);
  checks.length = 0;
  assert.deepEqual(appliedChatDamage("absent"), []);
  assert.deepEqual(checks, []);
  assert.equal(history.mock.callCount(), 1);

  first.receipt.applied = [{name: "Edited target"}];
  hooks.get("updateChatMessage")(first);
  assert.deepEqual(appliedChatDamage("roll").map(entry => entry.name), ["Edited target", "Second target"]);
  first.receipt.sourceMessageId = "another roll";
  hooks.get("updateChatMessage")(first);
  assert.deepEqual(appliedChatDamage("another roll"), first.receipt.applied);
  privateResult.isContentVisible = true;
  hooks.get("updateChatMessage")(privateResult);
  assert.deepEqual(appliedChatDamage("roll").map(entry => entry.name), ["Second target", "Private target"]);

  const late = chat("late", {sourceMessageId: "roll", applied: [{name: "New target"}]});
  messages.set(late.id, late);
  hooks.get("createChatMessage")(late);
  messages.delete(second.id);
  hooks.get("deleteChatMessage")(second);
  privateResult.receipt = undefined;
  hooks.get("updateChatMessage")(privateResult);
  assert.deepEqual(appliedChatDamage("roll"), late.receipt.applied);
  assert.equal(history.mock.callCount(), 1);
});

test("rule links reuse audience lookups and skip the index for ordinary or prelocalized content", async t => {
  const user = {isGM: false};
  globalThis.game = {user};
  t.after(() => { delete globalThis.game; delete globalThis.fromUuid; });
  const makeRecord = (pack, name) => ({
    path: `design/rules/${name}.md`, pack,
    uuid: `Compendium.heroes-of-legend.${pack}.JournalEntry.book.JournalEntryPage.${name}`,
    legacyUuid: `Compendium.heroes-of-legend.${pack}.JournalEntry.legacy.JournalEntryPage.${name}`,
  });
  const player = makeRecord("player-rules", "foundations");
  const restricted = makeRecord("da-rules", "bestiary");
  const records = [player, restricted];
  const iterateRecords = t.mock.fn(records[Symbol.iterator]);
  records[Symbol.iterator] = iterateRecords;
  const fetchIndex = t.mock.method(globalThis, "fetch", async () => ({ok: true, json: async () => ({records})}));
  function link({href, uuid, path} = {}) {
    return {
      href, dataset: {uuid, holRulePath: path},
      getAttribute: () => href, removeAttribute() {}, addEventListener() {},
      matches: selector => Boolean(selector.startsWith("a[href") ? href : uuid),
    };
  }
  function root(links = {}) {
    return {
      querySelectorAll(selector) {
        assert.match(selector, /a\[href.*a\[data-uuid.*a\[data-hol-rule-path\]/);
        return Object.values(links).flat();
      },
    };
  }
  const prelocalized = link({path: player.path});
  const ordinary = root();
  const selectOrdinary = t.mock.method(ordinary, "querySelectorAll");
  await localizeRuleLinks(ordinary);
  assert.equal(selectOrdinary.mock.callCount(), 1);
  await localizeRuleLinks(root({local: [prelocalized]}));
  assert.equal(prelocalized.dataset.holRuleBound, "true");
  assert.equal(fetchIndex.mock.callCount(), 0);

  const publicLink = link({href: `https://github.com/bruceamoser/heroes-of-legend/blob/main/${player.path}`});
  const privateLink = link({uuid: restricted.uuid});
  const legacyLink = link({uuid: player.legacyUuid});
  await localizeRuleLinks(root({sources: [publicLink], uuids: [privateLink, legacyLink]}));
  assert.equal(publicLink.dataset.holRulePath, player.path);
  assert.equal(legacyLink.dataset.holRulePath, player.path);
  assert.equal(privateLink.dataset.holRulePath, undefined);
  await assert.rejects(() => localRulePage(restricted.path), /unavailable/);

  user.isGM = true;
  await Promise.all([localizeRuleLinks(root({uuids: [privateLink]})), localizeRuleLinks(root({uuids: [link({uuid: restricted.legacyUuid})]}))]);
  assert.equal(privateLink.dataset.holRulePath, restricted.path);
  assert.equal(iterateRecords.mock.callCount(), 1);
  globalThis.fromUuid = async () => ({testUserPermission: () => false});
  await assert.rejects(() => localRulePage(restricted.path), /cannot read/);
  user.isGM = false;
  await assert.rejects(() => localRulePage(restricted.path), /unavailable/);
  assert.equal(fetchIndex.mock.callCount(), 1);
});
