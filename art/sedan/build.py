"""Generate the editable scene and the self-contained runtime asset.

Run from the repository root with Blender 4.3.2:
  blender -b --factory-startup --python-exit-code 1 -P art/sedan/build.py
Add -- --blend /path/to/stock.blend to keep the editable scene too.
"""

import argparse
import sys
import time
from pathlib import Path

import bpy

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
bpy.ops.wm.read_factory_settings(use_empty=True)

from cabin import build_cabin
from lamps import badges, grille, headlamp, trunk
from shell import bumpers, decks, doors, greenhouse, shell_sides, skin
from surface import ROOT, empty
from wheels import build_wheels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--blend", type=Path)
    parser.add_argument("--glb", type=Path, default=ROOT / "public/models/concept-01.glb")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])
    start = time.monotonic()
    car = empty("car")
    body = empty("body", car)
    shell_sides()
    bumpers()
    decks()
    greenhouse()
    doors()
    grille()
    for sign in (-1, 1):
        headlamp(sign)
    trunk()
    badges()
    skin.emit(body)
    build_cabin(body)
    build_wheels(car)
    if args.blend:
        bpy.ops.wm.save_as_mainfile(filepath=str(args.blend.resolve()), compress=True)
    args.glb.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(args.glb.resolve()),
        export_format="GLB",
        export_yup=True,
        export_cameras=False,
        export_lights=False,
    )
    print(
        f"Built {args.glb.name} in {time.monotonic() - start:.2f} s, {args.glb.stat().st_size} bytes"
    )


if __name__ == "__main__":
    main()
