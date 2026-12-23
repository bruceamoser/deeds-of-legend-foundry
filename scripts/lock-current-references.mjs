import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const repository = process.env.HOL_BOOK_REPOSITORY;
assert(repository, "Set HOL_BOOK_REPOSITORY to the local book repository");
const commit = process.env.HOL_BOOK_COMMIT;
assert.match(commit ?? "", /^[a-f0-9]{40}$/, "Set HOL_BOOK_COMMIT to the approved full source commit");
const root = new URL("../", import.meta.url);
const read = async path => JSON.parse(await readFile(new URL(path, root), "utf8"));
const gitBlob = path => execFileSync("git", ["-C", repository, "show", `${commit}:${path}`], { maxBuffer: 64 * 1024 * 1024 });
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const source = path => ({ path, sha256: hash(gitBlob(path)) });
const journalLock = await read("content/native-journals-source-lock.json");
const baseLock = await read("content/source-lock.json");
const manifestPath = "design/bestiary/art/manifest.json";
const manifest = JSON.parse(gitBlob(manifestPath));
const assets = manifest.entries.map(entry => {
  assert.equal(hash(gitBlob(entry.illustration)), entry.sha256, `Artwork hash mismatch: ${entry.id}`);
  assert(entry.alpha && entry.width > 0 && entry.height > 0, `Invalid portrait: ${entry.id}`);
  return { id: entry.id, path: entry.illustration, sha256: entry.sha256, width: entry.width, height: entry.height, alpha: entry.alpha, provenance: entry.provenance };
}).sort((a, b) => a.id.localeCompare(b.id, "en"));
assert.deepEqual(assets.map(entry => entry.id), baseLock.assets.map(entry => entry.id), "Portrait IDs changed");
assert.equal(new Set(assets.map(entry => entry.path)).size, assets.length, "Duplicate portrait paths");
const approval = "Approved spell and creature names and creature imagery, Foundry #402.";
const locks = {
  "content/native-journals-source-lock.json": { ...journalLock, commit, approval, records: journalLock.records.map(({ path }) => source(path)) },
  "content/creature-art-source-lock.json": { schemaVersion: 1, repository: baseLock.repository, commit, approval, counts: { portraits: assets.length }, records: [source(manifestPath), source("design/bestiary/art/prompts.json")], assets },
};
for (const [path, lock] of Object.entries(locks)) {
  const target = new URL(path, root);
  const text = JSON.stringify(lock, null, 2) + "\n";
  if (process.argv.includes("--check")) assert.equal(await readFile(target, "utf8"), text, `Source lock drift: ${path}`);
  else await writeFile(target, text);
}
console.info(`Verified ${journalLock.records.length} native journal sources and ${assets.length} current creature portraits at ${commit}`);
