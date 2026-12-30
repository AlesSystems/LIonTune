# LIonTune

A browser simulator where a player tunes one car, drives it and measures the difference.

## Language

**Sedan**:
The one fictional sports sedan the player drives and tunes. It is rear-wheel drive in the Stock setup, and tuning can change that.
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
The Sedan's untuned starting values, deliberately slow at 127 hp, without a turbo, so that tuning has room to show.
_Avoid_: Default config, base car

**Setup**:
All of the Sedan's tuned values together. The player always drives exactly one, and changing a value changes that Setup.
_Avoid_: Tune (as a noun), configuration, build

**Garage**:
The panel beside the drive where the player changes the Setup. The drive carries on while it is open.
_Avoid_: Workshop, settings, tuning menu

**Live adjustment**:
A change to a single value in the Garage, which takes effect on the Sedan where it is, even at speed. It never causes a Reset, unlike loading a Setup.
_Avoid_: Hot reload, tweak

**Saved setup**:
A Setup the player has named and kept in their browser. Loading one Resets the Sedan.
_Avoid_: Save slot, profile, preset

**Back to stock**:
Returning one control, or a whole group of controls, in the Garage to the Stock setup's values. It is a Live adjustment and leaves the Sedan where it is.
_Avoid_: Reset (that moves the Sedan to its starting point), undo, defaults

**Torque curve**:
How the engine's torque rises and falls with RPM. Tuning moves its peak towards low or high RPM without changing how high the peak is, so a later peak gives more power but a weaker pull at low RPM.
_Avoid_: Power curve, engine map

**Ready-made setup**:
One of the five fixed setups picked in the Developer panel to compare drives before the garage exists. Picking one Resets the Sedan.
_Avoid_: Preset, tune, configuration

**Automatic**:
The gearbox mode in which the Sedan chooses its own gear, and the mode a drive starts in.
_Avoid_: Auto mode, drive mode

**Manual**:
The gearbox mode in which the player chooses the gear. The clutch still works by itself and the engine never stalls.
_Avoid_: Sequential, stick shift, semi-automatic

**Differential lock**:
How strongly an axle's two driven wheels are made to turn together, from open to locked.
_Avoid_: LSD, diff strength

**Power delivery**:
How much of the engine's torque the ECU allows in the low gears. It is a tuned limit and never reacts to wheel slip.
_Avoid_: Throttle map, pedal map, traction control

**Throttle response**:
How quickly the engine follows the pedal, from sharp to lazy. It belongs to the engine's tune and is separate from Input ramping.
_Avoid_: Pedal sensitivity, throttle lag

**Turbo lag**:
How late boost arrives. More of it means boost takes longer to build and needs higher RPM.
_Avoid_: Spool time, boost threshold

**Torque split**:
The tuned share of drive torque sent to the front and rear axles in all-wheel drive.
_Avoid_: Centre differential, power split

**Shift point**:
The RPM at which the Automatic changes up, because the next gear would pull harder. It follows from the current tune and is not a tuning value.
_Avoid_: Redline, shift RPM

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
A hidden panel for checking the simulation, with readouts such as frame rate, wheel loads, tyre slip and boost, and the Ready-made setups. It is not the player's telemetry.
_Avoid_: Telemetry, dashboard
