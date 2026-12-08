#!/usr/bin/env python3
"""Derive the Foundry V14 ring subjects from the installed bestiary paintings."""

from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / "static/assets"
OUTPUT = ART / "creature-token-subjects"
CROPS = ROOT / "content/creature-token-crops.json"
CANVAS = 512
RADIUS = 170


def magick(*args):
    return subprocess.check_output(["magick", "-limit", "thread", "1", *args])


def build_subject(portrait, asset, focus, mask):
    if (
        len(focus) != 3
        or any(type(value) is not int for value in focus)
        or any(not 0 <= value <= 120 for value in focus[:2])
        or not 0 < focus[2] <= 120
    ):
        raise ValueError(f"Invalid crop for {portrait['id']}: {focus}")

    source = ROOT / asset["repositoryPath"]
    if sha256(source.read_bytes()).hexdigest() != asset["sha256"]:
        raise ValueError(f"Creature portrait bytes differ: {source}")

    width, height = asset["width"], asset["height"]
    x, y, size = focus
    edge = round(min(width, height) * size / 120)
    left = round(width * x / 120 - edge / 2)
    top = round(height * y / 120 - edge / 2)
    x0, y0 = max(0, left), max(0, top)
    x1, y1 = min(width, left + edge), min(height, top + edge)
    output = OUTPUT / f"{portrait['id']}.webp"
    # Transparent padding preserves near-edge framing. DstIn multiplies the
    # painting's existing transparency by the anti-aliased circular mask.
    magick(
        "-size", f"{edge}x{edge}", "canvas:none",
        "(", str(source), "+repage", "-crop", f"{x1-x0}x{y1-y0}+{x0}+{y0}", "+repage", ")",
        "-geometry", f"+{x0-left}+{y0-top}", "-compose", "Over", "-composite",
        "-filter", "Lanczos", "-resize", f"{2*RADIUS}x{2*RADIUS}",
        "-background", "none", "-gravity", "center", "-extent", f"{CANVAS}x{CANVAS}",
        str(mask), "-gravity", "center", "+geometry", "-compose", "DstIn", "-composite",
        "-strip", "-quality", "85", "-define", "webp:method=6",
        "-define", "webp:alpha-quality=100", str(output),
    )
    data = output.read_bytes()
    return {
        "id": portrait["id"],
        "crop": focus,
        "portraitSha256": asset["sha256"],
        "bytes": len(data),
        "sha256": sha256(data).hexdigest(),
    }


def main():
    from tempfile import TemporaryDirectory

    crops = json.loads(CROPS.read_text())
    art = json.loads((ART / "creatures/manifest.json").read_text())
    portraits = art["portraits"]
    if crops.keys() != {portrait["id"] for portrait in portraits}:
        raise ValueError("Creature-token crops must match the portrait catalog")
    assets = {asset["runtimePath"]: asset for asset in art["assets"]}
    OUTPUT.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory() as directory:
        mask = Path(directory) / "mask.png"
        center = (CANVAS - 1) / 2
        magick(
            "-size", f"{CANVAS}x{CANVAS}", "canvas:none", "-fill", "white",
            "-draw", f"circle {center},{center} {center},{center + RADIUS}", str(mask),
        )

        def generate(portrait):
            return build_subject(portrait, assets[portrait["asset"]], crops[portrait["id"]], mask)

        with ThreadPoolExecutor(max_workers=4) as executor:
            subjects = list(executor.map(generate, portraits))

    manifest = {
        "schemaVersion": 1,
        "canvas": CANVAS,
        "maskRadius": RADIUS,
        "encoder": subprocess.check_output(["magick", "-version"]).decode().splitlines()[0],
        "subjects": subjects,
    }
    (OUTPUT / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(f"Built {len(subjects)} creature token subjects")


if __name__ == "__main__":
    main()
