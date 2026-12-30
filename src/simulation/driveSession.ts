/** The one way into the simulation for the scene and the tests. */
import { createPhysicsWorld, STEP } from './physicsWorld'
import { stockSetup, type Setup } from './setup'
import { distanceMarkers, hasLeft, testingGround, type TestingGround } from './testingGround'
import { createVehicle, type Controls, type VehicleState } from './vehicle'

export { distanceMarkers, STEP, stockSetup, testingGround }
export type { Setup, TestingGround }
export type { Area } from './testingGround'
export type { Quaternion, Vector3 } from './vector'
export type { WheelState } from './vehicle'

/** Controls held down, by meaning rather than by key. */
export interface HeldControls {
  /** Drives forwards, or brakes while rolling backwards. */
  accelerate: boolean
  /** Brakes, or drives backwards once stopped. */
  brake: boolean
  steerLeft: boolean
  steerRight: boolean
  /** Brakes the rear wheels only. */
  handbrake: boolean
  reset: boolean
}

export interface Snapshot extends VehicleState {
  /** Steps since the start or the last Reset. */
  step: number
  /** Seconds since the start or the last Reset. */
  time: number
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
/** The Sedan counts as stopped below this speed, and as rolling above the next. */
const STOPPED_SPEED = 0.1
const ROLLING_SPEED = 0.5

export async function createDriveSession(
  setup: Readonly<Setup> = stockSetup,
  ground: Readonly<TestingGround> = testingGround,
) {
  // Loads Rapier, which the vehicle needs before it can be built.
  ;(await createPhysicsWorld()).free()
  const values = { ...setup }

  const released = (): Controls => ({
    forward: 0,
    reverse: 0,
    brake: 0,
    handbrake: 0,
    steer: 0,
  })

  function start() {
    return {
      vehicle: createVehicle(values),
      controls: released(),
      reversing: false,
      steps: 0,
    }
  }
  let drive = start()
  let resetHeld = false
  let leftover = 0

  const snapshot = (): Snapshot => ({
    step: drive.steps,
    time: drive.steps * STEP,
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
   * What the keys ask for. Brake-then-reverse decides which way they drive and
   * which of them brakes.
   */
  function demand(held: HeldControls): Controls {
    const speed = drive.vehicle.forwardSpeed()
    if (held.accelerate && !held.brake) {
      if (speed > -STOPPED_SPEED) drive.reversing = false
      else if (speed < -ROLLING_SPEED) drive.reversing = true
    } else if (held.brake && !held.accelerate) {
      if (speed < STOPPED_SPEED) drive.reversing = true
      else if (speed > ROLLING_SPEED) drive.reversing = false
    }
    const [driving, braking] = drive.reversing
      ? [held.brake, held.accelerate]
      : [held.accelerate, held.brake]
    // With both keys held the brake wins.
    const power = Number(driving && !braking)
    return {
      forward: drive.reversing ? 0 : power,
      reverse: drive.reversing ? power : 0,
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
    const pressedReset = held.reset && !resetHeld
    resetHeld = held.reset
    if (pressedReset) return restart()
    const target = demand(held)
    const last = drive.controls
    drive.controls = {
      forward: ramp(last.forward, target.forward),
      reverse: ramp(last.reverse, target.reverse),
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

  return {
    /** Runs the whole steps that fit in the time passed; the rest carries over. */
    advance(elapsedSeconds: number, held: HeldControls): Frame {
      if (elapsedSeconds > 0 && elapsedSeconds <= LONGEST_GAP) leftover += elapsedSeconds
      // The margin keeps rounding in the sum from losing a step.
      const steps = Math.floor(leftover / STEP + 1e-6)
      leftover = Math.max(0, leftover - steps * STEP)
      for (let i = 0; i < steps; i++) step(held)
      return { previous, current, blend: leftover / STEP }
    },
  }
}

export type DriveSession = Awaited<ReturnType<typeof createDriveSession>>
