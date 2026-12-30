# LIonTune

A browser simulator where a player tunes one car, drives it and measures the difference.

## Language

**Sedan**:
The one fictional rear-wheel-drive sports sedan the player drives and tunes.
_Avoid_: Vehicle model, player car

**Testing ground**:
The flat place where the Sedan is driven, with the same grip everywhere. It consists of the Straight and the Handling area.
_Avoid_: Map, track, level, world

**Straight**:
The 2 km marked strip of the Testing ground, used for acceleration and braking.
_Avoid_: Drag strip (a separate, later location), runway

**Handling area**:
The 300 × 300 m open part of the Testing ground beside the Straight, used for cornering.
_Avoid_: Skidpad (a separate, later location), car park

**Placeholder drive**:
The Phase 1 stand-in for the engine and gearbox: a rear-wheel force that is capped at low speed and limited by a fixed power at high speed. It has no gears or RPM.
_Avoid_: Engine, motor

**Input ramping**:
The gradual rise and fall of steering and pedals after an all-or-nothing key press. It shapes only what the driver asks for and never corrects the car.
_Avoid_: Driving assist, stability control, traction control

**Stock setup**:
The Sedan's untuned starting values, deliberately slow at 127 hp so that tuning has room to show.
_Avoid_: Default config, base car

**Peak grip**:
The most force a tyre can give, shared between braking, driving and cornering. Sliding past it gives less force, not more.
_Avoid_: Friction limit, max traction

**Chase view**:
The third-person camera that follows the Sedan along its direction of travel, and the view a drive starts in. When the player backs up on purpose, it stays behind the Sedan.
_Avoid_: Follow cam, external camera

**Cockpit view**:
The camera fixed at the driver's head inside the Sedan.
_Avoid_: First person, interior camera

**Reset**:
Putting the Sedan back at its starting point, stopped. It happens on request or when the Sedan leaves the Testing ground.
_Avoid_: Respawn, restart

**Developer panel**:
A hidden readout of frame rate, wheel loads and tyre slip for checking the simulation. It is not the player's telemetry.
_Avoid_: Telemetry, dashboard
