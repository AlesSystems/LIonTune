"""Render the shipped asset in a procedural photo studio with Blender 4.3.

blender -b --factory-startup --python-exit-code 1 -P art/sedan/render.py -- \
    --out /tmp/sedan --width 1440 --samples 48 --views hero side front rear
"""

import argparse
import sys
import time
from math import cos, pi, radians, sin
from pathlib import Path

import bpy
from mathutils import Vector

MODEL = Path(__file__).resolve().parents[2] / "public/models/concept-01.glb"
GROUND = -0.5
CENTRE = Vector((0, 0.08, 0.21))
# Orbit angle from head-on, elevation, horizontal field in metres, aspect.
VIEWS = {
    "hero": (41, 6.5, 5.22, 16 / 9),
    "side": (90, 1, 5.36, 2.1),
    "front": (0, 1, 2.81, 1.4),
    "rear": (180, 1, 2.81, 1.4),
}


def arguments():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--model", type=Path, default=MODEL)
    parser.add_argument("--width", type=int, default=1440)
    parser.add_argument("--samples", type=int, default=48)
    parser.add_argument("--views", nargs="+", choices=VIEWS, default=list(VIEWS))
    return parser.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])


def place(name, data, location, parent=None, aim=None):
    obj = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = parent
    obj.location = location
    if aim is not None:
        obj.rotation_euler = (Vector(aim) - obj.location).to_track_quat("-Z", "Y").to_euler()
    return obj


def studio():
    # Orbit the sweep, camera and softboxes together. Leave the GLB in its
    # native frame so each render shows the actual stance and material setup.
    rig = place("Studio", None, CENTRE)
    floor = GROUND - CENTRE.z
    profile = [(-32, floor)]
    for i in range(25):
        a = i * pi / 48
        profile.append((3.5 + 3 * sin(a), floor + 3 * (1 - cos(a))))
    profile.append((6.5, 10))
    mesh = bpy.data.meshes.new("Seamless")
    mesh.from_pydata(
        [(x, y, z) for y, z in profile for x in (-20, 20)],
        [],
        [(i, i + 1, i + 3, i + 2) for i in range(0, 2 * len(profile) - 2, 2)],
    )
    for face in mesh.polygons:
        face.use_smooth = True
    sweep = bpy.data.materials.new("Cool grey")
    sweep.use_nodes = True
    surface = sweep.node_tree.nodes.get("Principled BSDF")
    surface.inputs["Base Color"].default_value = (0.22, 0.225, 0.235, 1)
    surface.inputs["Roughness"].default_value = 0.57
    mesh.materials.append(sweep)
    place("Seamless", mesh, (0, 0, 0), rig)

    def softbox(name, at, power, width, height, aim=(0, 0, 0)):
        light = bpy.data.lights.new(name, "AREA")
        light.shape = "RECTANGLE"
        light.size, light.size_y = width, height
        light.energy = power
        place(name, light, at, rig, aim)

    softbox("Key", (-3, -2.5, 4.5), 590, 5.8, 2.5)
    softbox("Rim", (1.2, 3.2, 3.4), 470, 5.2, 1.3)
    softbox("Strip", (3.4, -2.8, 2.4), 170, 4, 0.42)
    softbox("Front fill", (0, -5.7, 0.4), 65, 4, 1.4)
    softbox("Wash", (0, 1.5, 3.7), 510, 7, 3.5, (0, 6, 1.0))
    return rig


def denoise(scene):
    # Some Linux packages ship Cycles without Open Image Denoise. In that case
    # smooth neighbouring samples only where the material colour stays similar.
    import _cycles

    scene.cycles.use_denoising = _cycles.with_openimagedenoise
    if scene.cycles.use_denoising:
        return
    scene.view_layers[0].cycles.denoising_store_passes = True
    scene.use_nodes = True
    tree = scene.node_tree
    layers = tree.nodes["Render Layers"].outputs
    blur = tree.nodes.new("CompositorNodeBilateralblur")
    blur.sigma_space = 1.15
    blur.sigma_color = 0.09
    tree.links.new(layers["Image"], blur.inputs["Image"])
    tree.links.new(layers["Denoising Albedo"], blur.inputs["Determinator"])
    tree.links.new(blur.outputs["Image"], tree.nodes["Composite"].inputs["Image"])


def main(args):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(args.model.resolve()))
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = args.samples
    denoise(scene)
    scene.cycles.max_bounces = 4
    scene.cycles.diffuse_bounces = 1
    scene.cycles.glossy_bounces = 3
    scene.cycles.sample_clamp_indirect = 4
    scene.render.resolution_percentage = 100
    scene.render.resolution_x = args.width
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.world = bpy.data.worlds.new("Ambient")
    scene.world.color = (0.115, 0.12, 0.13)
    rig = studio()
    camera = place("Inspection", bpy.data.cameras.new("Inspection"), (0, 0, 0), rig)
    scene.camera = camera
    args.out.mkdir(parents=True, exist_ok=True)

    for name in args.views:
        start = time.monotonic()
        azimuth, elevation, span, aspect = VIEWS[name]
        rig.rotation_euler.z = radians(azimuth)
        pitch = radians(elevation)
        # Keep the bottom orthographic ray above the floor at its origin.
        distance = 9.6 if name == "hero" else 36
        camera.location = (0, -distance * cos(pitch), distance * sin(pitch))
        camera.rotation_euler.x = pi / 2 - pitch
        camera.data.type = "PERSP" if name == "hero" else "ORTHO"
        camera.data.ortho_scale = span
        camera.data.lens = camera.data.sensor_width * distance / span
        scene.render.resolution_y = round(args.width / aspect)
        scene.render.filepath = str((args.out / f"{name}.png").resolve())
        bpy.ops.render.render(write_still=True)
        print(f"{name} rendered in {time.monotonic() - start:.2f} seconds", flush=True)


if __name__ == "__main__":
    main(arguments())
