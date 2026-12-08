import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { readWebpInfo } from "./creature-art.mjs";

const DIRECTORY = "assets/creature-token-subjects";
const ID = /^creature-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HASH = /^[a-f0-9]{64}$/;

export function creatureTokenSubjectPath(id) {
  assert.match(id, ID, "Invalid creature token subject ID");
  return `${DIRECTORY}/${id}.webp`;
}

export async function validateCreatureTokenArt(root, { crops } = {}) {
  const readJSON = async (path) => JSON.parse(await readFile(new URL(path, root), "utf8"));
  const [art, manifest] = await Promise.all([
    readJSON("assets/creatures/manifest.json"),
    readJSON(`${DIRECTORY}/manifest.json`),
  ]);
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.canvas, 512);
  assert.equal(manifest.maskRadius, 170);
  assert.match(manifest.encoder, /^Version: ImageMagick 7\./);
  assert.deepEqual(manifest.subjects.map(({ id }) => id), art.portraits.map(({ id }) => id),
    "Creature token subjects must match the portrait roster");

  const assets = new Map(art.assets.map((asset) => [asset.runtimePath, asset]));
  const expectedFiles = ["manifest.json"];
  let totalBytes = 0;
  for (const [index, subject] of manifest.subjects.entries()) {
    const portrait = art.portraits[index];
    const path = creatureTokenSubjectPath(subject.id);
    expectedFiles.push(`${subject.id}.webp`);
    assert.equal(subject.portraitSha256, assets.get(portrait.asset).sha256,
      `Outdated source portrait for ${subject.id}`);
    const [x, y, size] = subject.crop;
    assert(subject.crop.length === 3 && [x, y, size].every(Number.isInteger)
      && [x, y, size].every(value => value >= 0 && value <= 120) && size > 0,
    `Invalid subject crop for ${subject.id}`);
    if (crops) assert.deepEqual(subject.crop, crops[subject.id], `Outdated crop for ${subject.id}`);
    const bytes = await readFile(new URL(path, root));
    assert.equal(bytes.length, subject.bytes, `Subject byte count differs for ${subject.id}`);
    assert.match(subject.sha256, HASH);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), subject.sha256,
      `Subject hash differs for ${subject.id}`);
    assert.deepEqual(readWebpInfo(bytes), { width: 512, height: 512, alpha: true },
      `Subject must be a 512px alpha WebP for ${subject.id}`);
    totalBytes += bytes.length;
  }

  const files = await readdir(new URL(`${DIRECTORY}/`, root), { withFileTypes: true });
  assert(files.every(file => file.isFile()), "Token subjects must be ordinary files");
  assert.deepEqual(files.map(({ name }) => name).sort(), expectedFiles.sort(),
    "Unexpected creature token subject files");
  if (crops) assert.deepEqual(Object.keys(crops).sort(), art.portraits.map(({ id }) => id).sort());
  return { subjects: manifest.subjects.length, totalBytes };
}
