# LIonTune

<img src="docs/images/logo.jpg" width="600" alt="LIonTune logo: a white lion's head in profile with a red eye, its blue mane and three red streaks sweeping back like a speeding car" />

A physics-based car tuning and driving simulator that runs in the browser.

The idea is a simple loop: **Tune → Drive → Measure → Improve**. Every tuning change must affect the physics, and you must be able to measure the difference.

> **Status:** phases 1 and 2 are done. You can drive the car on the testing ground, in Automatic or Manual. Phase 3, the tuning garage, is built and waits for its [check on the MacBook](https://github.com/AlesSystems/LIonTune/issues/52): press G to tune the car while you drive and to save, export and import your setups. To run it, use the commands in [CLAUDE.md](CLAUDE.md#commands). The rest of this page describes the whole plan.

## The first version

- One highly configurable fictional sports sedan, one testing ground and one detailed tuning garage
- Performance figures, such as 0–100 km/h, quarter mile and braking distance, that come from the simulation and are never hard-coded
- 60 FPS on a MacBook Pro
- Works offline, with no backend, accounts or paid services

## What you will be able to tune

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

1. [Drivable 3D car and testing ground](https://github.com/AlesSystems/LIonTune/issues/2)
2. [Engine, gearbox and drivetrain](https://github.com/AlesSystems/LIonTune/issues/3)
3. [Tuning garage and live adjustments](https://github.com/AlesSystems/LIonTune/issues/4)
4. [Dyno, telemetry and performance tests](https://github.com/AlesSystems/LIonTune/issues/5)
5. [Advanced tyre and suspension physics](https://github.com/AlesSystems/LIonTune/issues/6)
6. [Graphics, sound and optimization](https://github.com/AlesSystems/LIonTune/issues/7)

After phase 6, the plan is to add swappable car parts: [brakes](https://github.com/AlesSystems/LIonTune/issues/10), [tyres, suspension, aero and weight](https://github.com/AlesSystems/LIonTune/issues/11), [engine, turbo and drivetrain](https://github.com/AlesSystems/LIonTune/issues/12), and a [supercharger](https://github.com/AlesSystems/LIonTune/issues/13).

## Planned stack

- **App:** Vite, TypeScript, React, Tailwind CSS
- **3D and physics:** Three.js for rendering, Rapier for rigid-body physics, custom TypeScript for vehicle dynamics
- **Sound and storage:** Web Audio API for engine sound, IndexedDB for saved configurations
- **3D models:** Blender

The project uses free and open-source dependencies and assets only.

## More detail

[CLAUDE.md](CLAUDE.md) holds the physics rules, the full scope and what is out of scope. Specs and tasks are in [GitHub Issues](https://github.com/AlesSystems/LIonTune/issues).

## License

[MIT](LICENSE)
