# LIonTune

A physics-based car tuning and driving simulator that runs in the browser. The core loop is **Tune → Drive → Measure → Improve**: every tuning change must affect the physics, and the player must be able to measure the difference.

## Status

Phases 1, 2 and 3 are done and checked on the MacBook. Since Phase 2 (#36) the engine, with an optional turbo, and the five-speed Automatic drive the front wheels, the rear wheels or all four, with an open or locked differential, and M switches to Manual. Since Phase 3 (#46) the Garage changes the engine, turbo, ECU, gears, drivetrain, tyres, brakes, aerodynamics and weight live, keeps the current Setup and Saved setups in the browser, and exports and imports Saved setups as a file.

G opens the Garage, which also loads the five Ready-made setups and the Saved setups. P opens the Developer panel, whose frame check button runs the one-minute frame check (full-screen Chrome, driving, on the MacBook's own display).

## Commands

Needs Node 22 (22.12 or later), 24, or 26 and later.

- `npm install`: install dependencies
- `npm run dev`: start the dev server
- `npm run typecheck`: type check the app, then the simulation without browser types
- `npm test`: run the tests once
- `npm run build`: type check and build into `dist/`
- `npm run preview`: serve the production build

## Structure

- `src/main.tsx`: starts the drive in a full-window canvas and mounts React above it
- `src/simulation/`: physics. No React, Three.js or browser features. `driveSession.ts` is its only entry for the scene, the Garage and tests. `controls.ts` describes each tuned value once, `powertrain.ts` holds the engine, clutch, gearbox and Torque split, `differential.ts` each driven axle's differential, `rootFinder.ts` the search both use, `automatic.ts` the choice of gear, `engine.ts` the torque curve and Shift points, `turbo.ts` the boost, `vehicle.ts` the chassis, brakes, aerodynamics and weight, `tyre.ts` the tyre forces, and `readyMadeSetups.ts` the Ready-made setups
- `src/garage/`: the Garage model (`garage.ts`), which holds the tuned values, the Setups and whether there are unsaved changes, and passes each change to the drive. `storedSetup.ts` is the form a Setup is kept in and the checks on anything read back, `setupFile.ts` the file that Saved setups are exported to and imported from, `setupStore.ts` the storage it is given, with an in-memory one for the tests, and `indexedDbStore.ts` the browser's. No React, and no browser features except in `indexedDbStore.ts`
- `src/input/`: reports which controls the keyboard holds, the view and panel keys and mouse drags. The keys rest while a text field has the focus
- `src/scene/`: plain Three.js; its frame loop runs outside React. `ground/` holds the look of the Testing ground: paint layout, surface shader, marks and textures made in code, and the sky, sun, shadows and haze over it
- `src/interface/`: React, for menus and on-screen text
- `tests/`: Vitest tests, run in Node
- `public/`: files copied as they are into the build, such as the tab icons

## First version

- One highly configurable fictional sports sedan, one testing ground, one detailed tuning garage.
- 60 FPS on a MacBook Pro.
- Works offline. No backend, accounts or paid services: total running cost is $0.

## Stack

- Vite, TypeScript, React, Tailwind CSS
- Three.js for rendering, Rapier for rigid-body physics
- Custom TypeScript for vehicle dynamics
- Web Audio API for engine sound, IndexedDB for saved configurations
- Blender for 3D models

Use free and open-source dependencies and assets only.

## Physics

```
driver input → engine → transmission → differential → tyre forces
suspension, road surface → tyre forces
tyre forces, aerodynamics → Rapier → rendering and telemetry
telemetry → tuning dashboard
```

- Simplified versions of established models: Pacejka-inspired tyres, raycast suspension, weight transfer, torque curves, turbo spool, aerodynamic drag, wheel slip.
- Keep vehicle dynamics free of React and Three.js imports, so they can be tested without a browser.
- Step the simulation at a fixed timestep, independent of frame rate, so measured runs are repeatable.
- Use SI units inside the simulation. Convert to km/h, hp and bar only for display.
- Performance figures (0–100 km/h, quarter mile, braking distance) must come from the simulation. Never hard-code them.

## Tuning parameters

| Category | Parameters |
|---|---|
| Engine | Displacement, RPM limit, torque curve |
| Turbo | Boost pressure, lag |
| ECU | Throttle response, power delivery |
| Transmission | Individual gear ratios, final drive |
| Drivetrain | FWD, RWD, AWD, differential |
| Suspension | Spring stiffness, damping, ride height |
| Wheels | Tyre pressure, width, grip |
| Alignment | Camber, toe |
| Brakes | Force, front/rear bias |
| Aerodynamics | Drag coefficient, downforce |
| Weight | Mass, weight distribution |

## Roadmap

1. Drivable 3D car and testing ground
2. Engine, gearbox and drivetrain
3. Tuning garage and live adjustments
4. Dyno, telemetry and performance tests
5. Advanced tyre and suspension physics
6. Graphics, sound and optimization

Work on the current phase only, unless the task says otherwise.

Later, not part of the first version: drag strip, highway, skidpad, racing circuit, G29 wheel support, AI race engineer.

## Out of scope

Soft-body deformation, realistic collision damage, traffic AI, multiplayer, large open-world cities, licensed car models, photorealistic graphics.

## Cloud sessions

- Repository hooks and `.mcp.json` don't load in Claude Projects threads. Install dependencies yourself before running anything.
- For browser checks, use the preinstalled Chrome at `/usr/bin/google-chrome` instead of downloading another browser.
- Don't report frame rates from a cloud machine as evidence for the 60 FPS target. That has to be measured on the MacBook.

## Agent skills

### Issue tracker

Issues and specs live in this repo's GitHub Issues. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage labels, unchanged. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `CONTEXT.md` and `docs/adr/` at the repo root, created when first needed. See `docs/agents/domain.md`.
