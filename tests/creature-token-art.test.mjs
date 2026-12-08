import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { currentCreaturePack } from "../scripts/generate-current-creature-pack.mjs";
import { validateCreatureTokenArt } from "../scripts/creature-token-art.mjs";

const root = new URL("../", import.meta.url);
const staged = new URL("dist/heroes-of-legend/", root);

test("the current creature pack uses dedicated ring subjects and ships every referenced image", async () => {
  const { subjects } = await validateCreatureTokenArt(staged);
  const creatures = await currentCreaturePack(root);
  assert.equal(creatures.length, subjects);
  const paths = new Set();
  for (const { img, prototypeToken, flags, system } of creatures) {
    const id = flags["heroes-of-legend"].catalogId;
    const texture = `systems/heroes-of-legend/assets/creature-token-subjects/${id}.webp`;
    assert.deepEqual(prototypeToken.ring, { enabled: true, subject: { texture, scale: 1 } });
    assert.equal(prototypeToken.texture.src, img);
    assert.equal(prototypeToken.width, system.footprint.width);
    assert.equal(prototypeToken.height, system.footprint.height);
    paths.add(texture);
  }
  assert.equal(paths.size, subjects);
});

test("packaged subject alpha confines the painting to the center two-thirds", () => {
  const verify = `
from pathlib import Path
from PIL import Image
outside = bytes(255 if (x-255.5)**2 + (y-255.5)**2 > 171.5**2 else 0
                for y in range(512) for x in range(512))
mask = Image.frombytes("L", (512, 512), outside)
for path in sorted(Path(".").glob("*.webp")):
    with Image.open(path) as subject:
        alpha = subject.getchannel("A")
        assert sum(alpha.histogram()[224:]) > 10000, path
        assert sum(alpha.histogram(mask)[1:]) == 0, path
`;
  execFileSync(process.env.PYTHON ?? "python3", ["-c", verify], {
    cwd: fileURLToPath(new URL("assets/creature-token-subjects/", staged)),
  });
});
