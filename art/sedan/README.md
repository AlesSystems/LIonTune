# Concept 01 · Stock sedan

![Porcelain white four-door sedan on silver five-spoke wheels](views/hero.jpg)

The [runtime GLB](../../public/models/concept-01.glb) is authored for LIonTune's Stock setup. This is a separate Phase 6 asset preview. The drive page still uses its existing Sedan.

[Front](views/front.jpg) · [Side](views/side.jpg) · [Rear](views/rear.jpg)

The four studio views use the same car and stance. The side view follows the reference’s arched window line, small rear quarter glass, door strips and unmodified ride height. The front uses separate reflector bowls and amber outer corners. The rear carries a recessed plate pocket and red lenses with a clear band. The physical wheelbase and 620 mm tyre diameter take priority over the varying perspective in the reference.

## Try it locally

Use the repository's supported Node version and install the locked dependencies with `npm ci`. Start `npm run dev` and open **/preview/sedan/** on the Vite origin. This is a development entry point. The normal production build starts at the drive page.

- Switch between Hero, Front, Side, Rear and Cockpit. Drag to orbit, scroll to zoom, or use Orbit for a slow turntable.
- Steer and spin the wheels. The calipers should follow steering and camber while the brake discs rotate. Change tyre width to inspect the sidewalls. Ride height moves the body and cabin together.
- Reset restores the authored stance. The sliders inspect transforms only. They neither tune the simulation nor reproduce its Ackermann steering.
- Run `node --experimental-strip-types art/sedan/check.mjs` to validate the GLB with Three.js against `stockSetup`. This checks embedded image bytes and geometry. Inspect the decoded badge and materials in the browser.

The preview uses local Three.js modules, a procedural room for reflections and a generated contact shadow. After dependency installation the local server needs no internet connection. This preview adds no service worker or offline cache to the game.

For a standalone review file, run `node preview/sedan/offline.mjs /tmp/LIonTune-Concept-01.html` with a fresh destination. This bundles only the inspector, including the GLB and licence notices. Open the saved file in a WebGL 2 browser that permits local HTML.

## Rebuild or edit

From the repository root with Blender 4.3.2 and its bundled Python, NumPy and glTF importer/exporter, run

```sh
blender -b --factory-startup --python-exit-code 1 -P art/sedan/build.py
```

This rewrites the GLB. To keep an editable Blender scene and export a separate candidate, use

```sh
blender -b --factory-startup --python-exit-code 1 -P art/sedan/build.py -- \
  --blend /tmp/concept-01.blend --glb /tmp/candidate.glb
blender -b --factory-startup --python-exit-code 1 -P art/sedan/render.py -- \
  --model /tmp/candidate.glb --out /tmp/stock-views --width 1360 --samples 40
```

The renderer imports the GLB into a fresh Cycles studio and writes PNGs. Omit `--model` to render the checked-in export. Use `--views hero` for one camera. A compositor filter runs when Open Image Denoise is unavailable.

The Python files are the source. Keep hand edits to a generated scene separately. `shell.py` defines the longitudinal sections, openings, glass and trim, `lamps.py` builds the optical assemblies and badges, and `surface.py` collects fixed surfaces by finish. The wheels and cabin have their own construction scripts. All geometry and studio lighting were made for this project. The only image input is the repository's [lion artwork](../../docs/images/logo.jpg), packed into the GLB as a masked texture. No external car meshes, manufacturer marks, environment maps or paid assets are used.

## Dimensions and motion

Metres, centre-of-gravity origin, identity `car` root. Blender faces −Y with Z up. The glTF export faces +Z with +Y up and +X on the driver's left. The shell's working drawings use height above ground and subtract the 0.50 m CG height at mesh creation. The main body spans approximately 4.66 m nose to tail. Mirrors extend beyond the fenders. The simulation's smaller ground-contact collider remains unchanged.

| Stock quantity | Value |
| --- | --- |
| Wheelbase and track | 2.80 m and 1.60 m |
| Front hub centres, glTF XYZ | (±0.800, −0.190, +1.344) m |
| Rear hub centres, glTF XYZ | (±0.800, −0.190, −1.456) m |
| Tyre radius and section width | 0.310 m and 0.205 m |
| Ground plane and lowest body clearance | −0.500 m and 0.154 m |
| Steering column centre and cockpit eye | (+0.36, +0.37, +0.40) and (+0.36, +0.72, −0.20) m |

The [research hierarchy](https://github.com/AlesSystems/LIonTune/blob/5c683246b91ed686b0bfad4adaf387182338a0de/docs/research/car-model.md) is preserved. Suffixes are `fl`, `fr`, `rl`, `rr`.

```text
car
├── body                      translate Y for ride height
│   └── steering_wheel        local Z rotation, existing 8:1 visual ratio
└── hub_*                     wheel centre from simulation
    └── steer_*               Y rotation
        └── camber_*          Z rotation
            ├── caliper_*     stationary about axle
            └── spin_*        X rotation
                ├── tyre_*    local X scale for section width
                ├── rim_*
                ├── spokes_*
                └── disc_*
```

## Export and review measurements

| Metric | Result |
| --- | --- |
| GLB | 2,575,832 bytes, one embedded image, 58 nodes |
| Geometry | 130,378 triangles counting all four wheel instances |
| Hero colour pass | 65 draw calls and 133,614 submitted triangles |
| Standalone inspector | 4,241,053 bytes with Three.js and the model embedded |
| Embedded GLB load in offline Chromium | 1.83 s with the cloud CPU also running Cycles |
| Blender 4.3.2 generator | 3.12 s for the export, 6.30 s on a repeat under concurrent load |

Times are cloud observations from script entry through export. The repeat produced identical GLB bytes. The browser counters exclude the floor and shadow passes and count both faces of transparent materials. Only the paint uses the physical clearcoat extension. Camera culling can change the totals.

The Node check covers the moving hierarchy and contact plane. The Vite inspector was exercised through all five cameras, then with the network disabled for controls, orbit and reset. The standalone HTML also rendered Hero and Side in an offline Chromium context with no external requests. Managed browser policy blocked direct file navigation, so the standalone check supplied its unmodified HTML to the browser in memory. The studio renders and inspector show the same geometry. The final export drops unused zero-weight coat metadata on the trim.

## Handoff

Once the parallel drive and ground changes settle, preload the local GLB during startup, pass its named `car` into `createSedan` in place of the model factory result, and apply the scene's existing reflections to the PBR materials. Retain the current frame interpolation, hub updates and view controls. Keep the existing model available if loading fails. Recheck full-lock wheel clearance, bright outdoor reflections, the cockpit sight line and the one-minute frame check on the MacBook before switching the default. Gauges and mirrors are static visual details.
