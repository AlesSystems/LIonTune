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
