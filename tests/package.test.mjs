import { test } from "node:test";
import assert from "node:assert/strict";
import { access, mkdtemp, cp, readFile, readdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { extractPack } from "@foundryvtt/foundryvtt-cli";
import { validatePackage } from "../scripts/validate.mjs";

async function fixture(t, mutate) {
  const directory = await mkdtemp(join(tmpdir(), "hol-package-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const root = pathToFileURL(`${directory}/`);
  await cp(new URL("../dist/heroes-of-legend/", import.meta.url), root, { recursive: true });
  const manifest = JSON.parse(await readFile(new URL("system.json", root), "utf8"));
  mutate(manifest);
  await writeFile(new URL("system.json", root), JSON.stringify(manifest));
  return root;
}

test("built package resolves every declared asset", async () => {
  await validatePackage(new URL("../dist/heroes-of-legend/", import.meta.url));
});
test("missing assets prevent distribution", async t => {
  const root = await fixture(t, m => { m.esmodules = ["missing.mjs"]; });
  await assert.rejects(validatePackage(root), { code: "ENOENT" });
});
test("asset paths cannot escape the package", async t => {
  const root = await fixture(t, m => { m.styles = ["../outside.css"]; });
  await assert.rejects(validatePackage(root), /Unsafe package path/);
});
for (const path of ["%2e%2e/outside.css", "file:/tmp/outside.css", "lang/en.json#ignored"]) {
  test(`reject URL interpretation of asset path ${path}`, async t => {
    const root = await fixture(t, m => { m.styles = [path]; });
    await assert.rejects(validatePackage(root), /Unsafe package path/);
  });
}
test("a directory cannot serve as a module", async t => {
  const root = await fixture(t, m => { m.esmodules = ["lang"]; });
  await assert.rejects(validatePackage(root), /Invalid asset type/);
});

test("a syntax error in a shipped secondary module prevents distribution", async t => {
  const root = await fixture(t, () => {});
  await writeFile(new URL("broken-sheet.mjs", root), '<section>not JavaScript</section>');
  await assert.rejects(validatePackage(root), /Command failed/);
});

test("released compendiums resolve Deeds-owned icons, portraits and token art", async t => {
  const workspace = await mkdtemp(join(tmpdir(), "hol-pack-art-"));
  t.after(() => rm(workspace, { recursive: true, force: true }));
  const root = new URL("../dist/heroes-of-legend/", import.meta.url);
  const manifest = JSON.parse(await readFile(new URL("system.json", root), "utf8"));
  const images = new Set();
  for (const pack of manifest.packs) {
    assert.ok(pack.banner, `${pack.name} is missing a banner`);
    images.add(pack.banner);
    const extracted = join(workspace, pack.name);
    // Opening LevelDB for extraction writes a log. Keep release inputs immutable.
    const database = join(workspace, pack.name + "-db");
    await cp(fileURLToPath(new URL(pack.path, root)), database, { recursive: true });
    await extractPack(database, extracted);
    for (const file of await readdir(extracted)) {
      const document = JSON.parse(await readFile(join(extracted, file)));
      if (["Item", "Actor"].includes(pack.type)) {
        assert.ok(document.img, `${pack.name}: ${document.name} is missing an image`);
        images.add(document.img);
      }
      if (pack.type === "Actor") {
        images.add(document.prototypeToken.texture.src);
        images.add(document.prototypeToken.ring.subject.texture);
      }
      if (pack.type === "JournalEntry") {
        for (const page of document.pages ?? []) {
          if (page.src) images.add(page.src);
        }
      }
    }
  }
  for (const image of images) {
    assert.match(image, /^systems\/heroes-of-legend\/[a-z0-9._\/-]+$/i);
    await access(new URL(image.slice("systems/heroes-of-legend/".length), root));
  }
});
