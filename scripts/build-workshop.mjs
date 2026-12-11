import { currentReferenceMarkdown } from "./content/current-reference.mjs";
import { applyForgePlaytest, applyForgePlaytestJournals } from "../src/rules/forge-playtest-catalog.mjs";
import { workshopCatalogs } from "../src/rules/workshop-forge-catalog.mjs";
import { workshopPlaytestParty } from "./workshop-playtest-party.mjs";
import { cp, mkdir, rm, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { workshopCreatureCatalog } from "./content/workshop-creatures.mjs";
const root = new URL("../", import.meta.url);
const out = new URL("dist/workshop/", root);
const choices = JSON.parse(
  await readFile(new URL("static/data/choices.json", root)),
);
const inventory = JSON.parse(
  await readFile(new URL("static/data/inventory.json", root)),
);
const references = JSON.parse(
  await readFile(new URL("web/data/references.json", root)),
);
if (
  references.sourceCommit !== choices.sourceCommit ||
  inventory.sourceCommit !== choices.sourceCommit
)
  throw new Error(
    "Workshop references need to match the current catalog edition.",
  );
const journals = JSON.parse(
  await readFile(new URL("web/data/journals.json", root)),
);
const sourceLock = JSON.parse(
  await readFile(new URL("content/source-lock.json", root)),
);
if (journals.sourceCommit !== choices.sourceCommit)
  throw new Error("Journal edition differs from catalogs.");
const lockedRules = sourceLock.records.filter((r) =>
  r.path.startsWith("design/rules/"),
);
if (
  journals.records.length !== lockedRules.length ||
  new Set(journals.records.map((r) => r.source.path)).size !==
    lockedRules.length ||
  new Set(journals.records.map((r) => r.id)).size !== lockedRules.length
)
  throw new Error("Incomplete rule journals.");
for (const record of journals.records) {
  const locked = lockedRules.find((r) => r.path === record.source.path);
  if (
    !locked ||
    locked.sha256 !== record.source.sha256 ||
    createHash("sha256").update(record.markdown).digest("hex") !== locked.sha256
  )
    throw new Error(`Journal differs from pinned source: ${record.id}`);
}
for (const record of [
  ...choices.records,
  ...inventory.equipment,
  ...inventory.recipes,
].filter((r) => !r.reference)) {
  const ref = references.records[record.id];
  if (
    !ref ||
    ref.source.path !== record.source.path ||
    ref.source.sha256 !== record.source.sha256 ||
    createHash("sha256").update(ref.markdown).digest("hex") !==
      record.source.sha256
  )
    throw new Error(
      `Workshop reference is missing or differs from its pinned source: ${record.id}`,
    );
}
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
for (const [from, to] of [
  ["web/", ""],
  ["src/rules/", "rules/"],
  ["static/fonts/", "fonts/"],
])
  await cp(new URL(from, root), new URL(to, out), { recursive: true });
await mkdir(new URL("data/", out), { recursive: true });
for (const name of ["choices", "inventory", "wounds"])
  await cp(
    new URL(`static/data/${name}.json`, root),
    new URL(`data/${name}.json`, out),
  );
const [forge, forgeJournals, forgeReferences, forgeParty] = await Promise.all(
  ["forge", "forge-journals", "forge-references", "forge-party"].map(async (name) =>
    JSON.parse(await readFile(new URL(`static/data/${name}.json`, root))),
  ),
);
const forgeLock = JSON.parse(await readFile(new URL("content/forge-source-lock.json", root)));
if ([forge, forgeJournals, forgeReferences, forgeParty].some(({ sourceCommit }) => sourceCommit !== forgeLock.commit))
  throw new Error("Character Workshop Forge data differs from the approved book revision.");
const [baseCreatures, creatureOverrides, sheetArt] = await Promise.all(
  ["static/data/creatures.json", "static/data/forge-creatures.json", "web/data/sheet-art.json"].map(async (path) =>
    JSON.parse(await readFile(new URL(path, root))),
  ),
);
function currentReference(record) {
  return { ...record, markdown: currentReferenceMarkdown(record.markdown, record.source.path) };
}
const currentJournals = forge.rulesRevision === 299 ? forgeJournals : applyForgePlaytestJournals(forgeJournals);
const withCurrentReferences = catalog => ({
  ...catalog,
  records: Object.fromEntries(Object.entries(catalog.records).map(([id, record]) => [id, currentReference(record)])),
});
const playtest = applyForgePlaytest(forge, forgeReferences);
const wounds = JSON.parse(await readFile(new URL("static/data/wounds.json", root)));
const party = workshopPlaytestParty(forgeParty.party, workshopCatalogs(choices, inventory, wounds, playtest.forge, playtest.references));
for (const [name, data] of Object.entries({
  forge: playtest.forge,
  references: withCurrentReferences(references),
  "forge-journals": {
    ...currentJournals,
    records: currentJournals.records.map(currentReference),
  },
  "forge-references": withCurrentReferences(playtest.references),
  creatures: workshopCreatureCatalog(baseCreatures, creatureOverrides, sheetArt, forgeLock.commit),
  example: party[0].draft, party,

})) {
  await writeFile(new URL(`data/${name}.json`, out), JSON.stringify(data));
}
await writeFile(new URL(".nojekyll", out), "");
console.info("Built dist/workshop (shared rules and catalogs; no Foundry runtime).");
