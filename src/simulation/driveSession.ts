/** The one way into the simulation for the scene and the tests. */
import {
  allowedValues,
  controls,
  enginePeaks,
  GEAR_GAP,
  limitsOf,
  stockValues,
  tunedSetup,
  tunedValues,
} from './controls'
import { createPhysicsWorld, ROLLING_SPEED, STEP, STOPPED_SPEED } from './physicsWorld'
import { readyMadeSetups } from './readyMadeSetups'
import { stockSetup, type Setup } from './setup'
import { distanceMarkers, hasLeft, testingGround, type TestingGround } from './testingGround'
import { createVehicle, type Controls, type VehicleState } from './vehicle'

export { distanceMarkers, readyMadeSetups, STEP, stockSetup, testingGround }
export { allowedValues, controls, enginePeaks, GEAR_GAP, limitsOf, stockValues }
export { tunedSetup, tunedValues }
export type {
  ChoiceControl,
  Control,
  ControlId,
  Group,
  NumberControl,
  NumberId,
  TunedValues,
} from './controls'
export type { PeakFigures } from './engine'
export type { ReadyMadeSetup } from './readyMadeSetups'
export type { Setup, TestingGround }
export type { Drivetrain, TorquePoint } from './setup'
export type { Area } from './testingGround'
export type { Quaternion, Vector3 } from './vector'
export type { WheelState } from './vehicle'

/** Controls held down, by meaning rather than by key. */
export interface HeldControls {
  /** Drives forwards, or brakes while backing up on purpose. */
  accelerate: boolean
  /** Brakes until stopped, then drives backwards. */
  brake: boolean
  steerLeft: boolean
  steerRight: boolean
  /** Brakes the rear wheels only. */
  handbrake: boolean
  reset: boolean
  /** In Manual, one gear per press. */
  shiftUp: boolean
  shiftDown: boolean
  /** Between Automatic and Manual, once per press. */
  switchMode: boolean
}

export type Mode = 'automatic' | 'manual'

export interface Snapshot extends VehicleState {
  /** Steps since the start or the last Reset. */
  step: number
  /** Seconds since the start or the last Reset. */
  time: number
  /** Backing up on purpose with the brake key, not sliding backwards. */
  reverseEngaged: boolean
  mode: Mode
}

/** The last two snapshots, and how far the clock is from one to the next. */
export interface Frame {
  previous: Snapshot
  current: Snapshot
  /** 0 to 1. */
  blend: number
}

/** A longer gap between calls, in s, is a pause and is not simulated. */
const LONGEST_GAP = 0.25
/** Seconds for a pedal to travel fully. */
const PEDAL_TRAVEL_TIME = 0.2
/** Seconds for the steering to travel from straight ahead to full lock. */
const STEER_TRAVEL_TIME = 0.35
/** The controls that act once for each press, however long the key is held. */
const PRESSES = ['reset', 'shiftUp', 'shiftDown', 'switchMode'] as const
type Press = (typeof PRESSES)[number]

/** Deep, so that a caller changing the arrays can't change a drive. */
const copy = (setup: Readonly<Setup>): Setup => ({
  ...setup,
  torqueCurve: setup.torqueCurve.map((point) => ({ ...point })),
  gearRatios: [...setup.gearRatios],
  drivetrainLoss: { ...setup.drivetrainLoss },
})

export async function createDriveSession(
  setup: Readonly<Setup> = stockSetup,
  ground: Readonly<TestingGround> = testingGround,
) {
  // Loads Rapier, which the vehicle needs before it can be built.
  ;(await createPhysicsWorld()).free()
  let values = copy(setup)

  const released = (): Controls => ({
    manual: false,
    shift: 0,
    throttle: 0,
    reverse: false,
    brake: 0,
    handbrake: 0,
    steer: 0,
  })

  function start() {
    return {
      vehicle: createVehicle(values),
      controls: released(),
      /** Set by the brake key once stopped, and held until driving forwards again. */
      reverseEngaged: false,
      steps: 0,
    }
  }
  let drive = start()
  /** A Live adjustment waiting for the next step. */
  let waiting: Setup | null = null
  /** The player's choice, which a Reset keeps. */
  let mode: Mode = 'automatic'
  /** The press controls held at the last call, as each acts only when it goes down. */
  const down = new Set<Press>()
  /** Presses still to act on. A call to advance can run no step at all. */
  const pending = new Set<Press>()
  let leftover = 0

  const snapshot = (): Snapshot => ({
    step: drive.steps,
    time: drive.steps * STEP,
    reverseEngaged: drive.reverseEngaged,
    mode,
    ...drive.vehicle.read(),
  })
  let current = snapshot()
  let previous = current

  /** Reset: back to the start, stopped. */
  function restart() {
    // A new world, so nothing of the old drive carries over.
    drive.vehicle.free()
    drive = start()
    current = previous = snapshot()
  }

  /**
   * What the keys ask for. The brake key brakes until the Sedan has stopped
   * moving over the ground in any direction, which engages reverse. The
   * accelerate key drives forwards, even in a slide, and brakes only while the
   * Sedan is backing up with reverse engaged.
   */
  function demand(held: HeldControls) {
    const forwardSpeed = drive.vehicle.forwardSpeed()
    const backedToRest = held.accelerate && forwardSpeed >= -STOPPED_SPEED
    if (forwardSpeed > ROLLING_SPEED || backedToRest) drive.reverseEngaged = false
    else if (held.brake && !held.accelerate && drive.vehicle.groundSpeed() < STOPPED_SPEED)
      drive.reverseEngaged = true

    let driving = held.accelerate
    let braking = held.brake
    // Reverse still engaged means the Sedan has not finished backing up.
    if (held.accelerate && !held.brake && drive.reverseEngaged) {
      driving = false
      braking = true
    } else if (held.brake && !held.accelerate && drive.reverseEngaged) {
      driving = true
      braking = false
    }
    // With both keys held the brake wins.
    return {
      throttle: Number(driving && !braking),
      reverse: drive.reverseEngaged,
      brake: Number(braking),
      handbrake: Number(held.handbrake),
      steer: Number(held.steerLeft) - Number(held.steerRight),
    }
  }

  /** Input ramping. It follows the keys only and never looks at the tyres. */
  function ramp(from: number, to: number, travelTime = PEDAL_TRAVEL_TIME) {
    const travel = STEP / travelTime
    return from + Math.min(travel, Math.max(-travel, to - from))
  }

  function step(held: HeldControls) {
    // Before a Reset, so that the Sedan is already Reset with the new values.
    if (waiting) {
      values = waiting
      waiting = null
      drive.vehicle.adjust(values)
    }
    if (pending.has('switchMode')) toggleMode()
    const shift = pending.has('shiftUp')
      ? pending.has('shiftDown') ? 0 : 1
      : pending.has('shiftDown') ? -1 : 0
    const reset = pending.has('reset')
    pending.clear()
    if (reset) return restart()
    const target = demand(held)
    const last = drive.controls
    drive.controls = {
      manual: mode === 'manual',
      shift,
      throttle: ramp(last.throttle, target.throttle),
      reverse: target.reverse,
      brake: ramp(last.brake, target.brake),
      handbrake: ramp(last.handbrake, target.handbrake),
      steer: ramp(last.steer, target.steer, STEER_TRAVEL_TIME),
    }
    drive.vehicle.step(drive.controls)
    drive.steps += 1
    previous = current
    current = snapshot()
    // Checked every step, so the frame rate doesn't change where it happens.
    if (hasLeft(ground, current.position.x, current.position.z)) restart()
  }

  const toggleMode = () => (mode = mode === 'automatic' ? 'manual' : 'automatic')

  return {
    /** Resets the Sedan with other values. The mode stays. */
    changeSetup(next: Readonly<Setup>) {
      values = copy(next)
      waiting = null
      // A mode key still waiting for its step counts; the rest was for the old drive.
      if (pending.has('switchMode')) toggleMode()
      pending.clear()
      leftover = 0
      restart()
    },
    /**
     * A Live adjustment: other values from the next step on, without a Reset. The
     * last one before a step wins.
     */
    adjust(next: Readonly<Setup>) {
      waiting = copy(next)
    },
    /** Runs the whole steps that fit in the time passed; the rest carries over. */
    advance(elapsedSeconds: number, held: HeldControls): Frame {
      if (elapsedSeconds > 0 && elapsedSeconds <= LONGEST_GAP) leftover += elapsedSeconds
      for (const press of PRESSES) {
        if (held[press] && !down.has(press)) pending.add(press)
        if (held[press]) down.add(press)
        else down.delete(press)
      }
      // The margin keeps rounding in the sum from losing a step.
      const steps = Math.floor(leftover / STEP + 1e-6)
      leftover = Math.max(0, leftover - steps * STEP)
      for (let i = 0; i < steps; i++) step(held)
      return { previous, current, blend: leftover / STEP }
    },
  }
}

export type DriveSession = Awaited<ReturnType<typeof createDriveSession>>
