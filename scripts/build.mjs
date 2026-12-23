import { validateCreatureTokenArt } from "./creature-token-art.mjs";
import { runtimeSourceGraph } from "./runtime-source-graph.mjs";
import { generateCurrentCreaturePack } from "./generate-current-creature-pack.mjs";
import { generateCurrentAbilityPack } from "./generate-current-ability-pack.mjs";
import { writeSpellArt } from "./content/spell-art.mjs";
import { generateWoundTables } from "./generate-wound-tables.mjs";
import { cp, mkdir, readFile, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { compilePack } from "@foundryvtt/foundryvtt-cli";
import { validateNativeJournals } from "./validate-native-journals.mjs";
import {
  buildContentPackArtifacts,
  CONTENT_PACK_DEFINITIONS,
  readContentPackCatalogs,
  verifyAuthoredContentPacks,
} from "./content/content-packs.mjs";
import {
  formatCreatureArtReport,
  validateCreatureArt,
  writeCreaturePortraitAliases,
} from "./creature-art.mjs";

const root = new URL("../", import.meta.url);
const output = new URL("dist/heroes-of-legend/", root);
await validateNativeJournals(root);
const abilityDocuments = await generateCurrentAbilityPack({root,check:true});
await generateCurrentCreaturePack({root,check:true});
await generateWoundTables(root, {check:true});
const catalogs = await readContentPackCatalogs(root);
const artifacts = buildContentPackArtifacts(catalogs);
await verifyAuthoredContentPacks(root, artifacts);
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
const sourceArt = JSON.parse(await readFile(new URL("static/assets/creatures/manifest.json", root)));
const retiredPaths = new Set((sourceArt.retainedAssets ?? []).map(asset =>
  fileURLToPath(new URL(`static/${asset.runtimePath}`, root))));
await cp(new URL("static/", root), output, { recursive: true, filter: path => !retiredPaths.has(path) });
await writeCreaturePortraitAliases(output, sourceArt, catalogs.lock);
await writeSpellArt(output, abilityDocuments);
// Creature and summon intake catalogs are build inputs; native play reads the
// Actor packs. Shared Workshop imports retain their pinned normalization inputs.
for (const name of ["creatures"])
  await rm(new URL(`data/${name}.json`, output));
const runtimeGraph=await runtimeSourceGraph(root);
await cp(new URL("src/", root), output, {recursive:true,filter:path=>!path.endsWith(".mjs") || runtimeGraph.modules.has(path)});
// Only the current native applications' templates belong in the installed package.
for(const filename of await (await import("node:fs/promises")).readdir(new URL("templates/",output)))
  if(filename.endsWith(".hbs")&&!runtimeGraph.templates.has(filename))await rm(new URL(`templates/${filename}`,output));
const creatureArt = await validateCreatureArt(output, { distribution: true });
const crops = JSON.parse(await readFile(new URL("content/creature-token-crops.json", root), "utf8"));
const tokenArt = await validateCreatureTokenArt(output, { crops });
console.info(`Validated ${tokenArt.subjects} creature token subjects (${tokenArt.totalBytes} bytes).`);
for (const pack of CONTENT_PACK_DEFINITIONS) {
  await compilePack(
    fileURLToPath(new URL(["abilities","creatures"].includes(pack.name) ? `content/current-packs/${pack.directory}/` : `content/packs/${pack.directory}/`, root)),
    fileURLToPath(new URL(pack.path, output)),
  );
}
for (const name of ["player-rules", "da-rules"]) {
  await compilePack(fileURLToPath(new URL(`content/journals/${name}/`, root)), fileURLToPath(new URL(`packs/${name}`, output)));
}
// Legacy wound table sources remain for migration fixtures; current distribution uses scars.
console.info(
  `Built ${fileURLToPath(output)} with ${formatCreatureArtReport(creatureArt)}`,
);
// The native PC surface mounts the same controller, styles and pinned data as
// the published Workshop. Keep its relative rule imports and assets intact.
await import('./build-workshop.mjs');
await cp(new URL('dist/workshop/', root), new URL('workshop/', output), {recursive:true,filter:source=>!source.endsWith('/.nojekyll')});

for(const asset of runtimeGraph.assets)await (await import("node:fs/promises")).access(new URL(asset,output));
