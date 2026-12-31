# How to create the car model

Checked on 2026-12-29. Question: what is the fastest reliable way to get a well-designed 3D car that fits this project's rules (fictional sedan, free assets with a clear licence, offline, 60 FPS, not photorealistic)?

## Recommendation

**Build the car in Blender from a Python script, then finish the body surfaces by hand.**

1. **Phase 1:** use simple shapes built in code, but give them the node layout below. The final model can then replace them without changes to the vehicle code.
2. **Phase 6, or earlier as its own task:** generate the sedan with a Blender script. The script sets the proportions, wheels, pivots, interior and materials.
3. **Final polish:** open the generated `.blend` and refine the body surfaces by hand. From then on the `.blend` is the source, because re-running the script would overwrite the hand work.

Don't build the car on an AI-generated or downloaded model. None of the ones checked is a sedan with a clear licence, separate wheels, an interior and a finished look.

## What the test showed

A throwaway script built a fictional sedan with Blender 5.3.1 running without a window, exported it as GLB and loaded it in Three.js 0.188.0. The script is not in this repo.

![Script-built test sedan: front, rear, side with tuning changes applied, and cockpit view](images/car-script-test.jpg)

| Result | Value |
|---|---|
| Passes | 2: a first version and one refinement |
| Time to run the script | about 1 second |
| File size | 750 KB, uncompressed, no textures |
| Triangles | 43,352 |
| Meshes | 88. Parts that never move should be joined to cut draw calls |

- Steering, wheel spin, camber, tyre width and ride height were each changed at runtime by moving or scaling a node.
- Clearcoat paint survived the export.
- The shape reads as a sedan but is plain. There are visible kinks at the nose corners and tail, the wheel arches are simple cuts, and the dashboard is made of boxes. This is why step 3 exists.
- Frame rate was not measured. That has to happen on the MacBook.

## Node layout

```
car
├── body                 ride height: move up or down
│   └── steering_wheel
└── hub_fl, hub_fr, hub_rl, hub_rr
    └── steer_*          rotate around the vertical axis
        └── camber_*     rotate around the forward axis
            ├── caliper_*    does not spin
            └── spin_*       rotate around the axle
                ├── tyre_*   tyre width: scale along the axle
                └── rim_*, spokes_*, disc_*
```

Things that are easy to get wrong:

- **Direction and sides.** A car that faces -Y in Blender faces +Z in Three.js, and its left side is then +X. The test script got this wrong: it named the wheels for the wrong side and made the car right-hand drive. Check left and right after the first export.
- **Shape keys.** Blender's exporter warns that Apply Modifiers ["prevents exporting shape keys"](https://raw.githubusercontent.com/blender/blender/blender-v5.3-release/scripts/addons_core/io_scene_gltf2/__init__.py). Moving nodes avoids the problem.
- **Optimisers that merge parts.** gltfpack [can merge meshes on nodes that aren't animated](https://raw.githubusercontent.com/zeux/meshoptimizer/master/gltf/README.md), which would break the wheels. Use `-kn` to keep named nodes.

## Options compared

| Option | Sedan | Separate wheels | Interior | Licence | Verdict |
|---|---|---|---|---|---|
| Blender script plus hand polish | Yes | Yes | Yes | Ours | **Recommended** |
| Low-Poly Sedan by scailman | Yes | Yes | Yes | CC BY | Fallback, but only 6.3k triangles |
| Khronos CarConcept | No, two-door | Yes, after fixes | Yes | CC BY 4.0, logos excluded | Quality reference |
| Kenney racing kit | Truck checked | Yes | None seen | CC0 | Too cartoonish |
| three.js `ferrari.glb` | No | Yes | Not checked | Unclear | Do not use |
| AI generators | Any shape | Not offered in the open models checked | Not offered in the open models checked | Varies | Ideas only |

### Ready-made models

- **[Low-Poly Sedan](https://sketchfab.com/3d-models/low-poly-sedan-car-aeb2699532b4402e8b75ec8888b800b9):** the author states that the wheels, doors, steering wheel and lights are separate. The file was not downloaded, and it was not checked for resemblance to a real car.
- **[CarConcept](https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/CarConcept/README.md):** the best-looking free car found, and it loaded in the same test scene. It has 213,347 triangles, 109 meshes and an 11.8 MB file. The front wheels are saved in a steered position, and the brake pads would spin with the wheels. Its [licence](https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/CarConcept/LICENSE.md) excludes the Khronos logos, which are on the tyres.
- **[Kenney racing kit](https://raw.githubusercontent.com/KenneyNL/Starter-Kit-Racing/main/README.md):** the models are CC0. The truck that was checked has 989 triangles.
- **`ferrari.glb`:** the three.js example credits it as a [Ferrari 458 Italia](https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/webgl_materials_car.html), which breaks the rule against licensed cars.

### AI generators

The open models' documentation offers no ready-to-use wheels or interior, so the output would still need splitting and rebuilding. No generator was run for this research.

- **[TRELLIS.2](https://raw.githubusercontent.com/microsoft/TRELLIS.2/main/README.md):** MIT, but needs an NVIDIA GPU with at least 24 GB, so it won't run on a MacBook. It also depends on [nvdiffrast](https://raw.githubusercontent.com/NVlabs/nvdiffrast/main/LICENSE.txt), which is non-commercial.
- **[Hunyuan3D 2.1](https://raw.githubusercontent.com/Tencent-Hunyuan/Hunyuan3D-2.1/main/LICENSE):** the licence does not apply in the EU, UK or South Korea and forbids using its output there. That doesn't suit a public repo.
- **[Meshy, free plan](https://help.meshy.ai/en/articles/16102098-can-i-use-meshy-assets-commercially):** output is CC BY 4.0 and must credit Meshy.

## Tools and rendering

- **Blender:** [`bpy` 5.3.1](https://pypi.org/pypi/bpy/json) installs from PyPI and needs Python 3.13. It has a build for Apple silicon Macs and for Linux, so the script can run in cloud sessions. The PyPI build tested here has no Draco or meshopt compression, so compress in a separate step if needed.
- **Licence of the result:** the [GPL](https://raw.githubusercontent.com/blender/blender/main/doc/license/GPL-license.txt) covers a program's output only if the output is itself based on the program. A car model isn't.
- **Paint:** use `MeshPhysicalMaterial` with clearcoat on the paint only. Three.js notes its [higher cost per pixel](https://raw.githubusercontent.com/mrdoob/three.js/r188/src/materials/MeshPhysicalMaterial.js).
- **Glass:** use plain transparency. Physical transmission adds an [extra render pass](https://raw.githubusercontent.com/mrdoob/three.js/r188/src/renderers/WebGLRenderer.js), and the cockpit camera always looks through the windscreen.
- **Reflections:** [`RoomEnvironment`](https://raw.githubusercontent.com/mrdoob/three.js/r188/examples/jsm/environments/RoomEnvironment.js) lights the car without an image file, so it works offline.

## Not verified

- Blender's own licence FAQ, and Kenney's, Quaternius's and Poly Haven's websites, could not be opened. A suitable CC0 sedan may exist there.
- Terms for Tripo and Rodin.
- Frame rate and load time on the MacBook.
- No search was made for real cars that the test sedan might resemble. Do this before the final model ships.
