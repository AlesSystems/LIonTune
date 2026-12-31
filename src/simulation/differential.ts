/**
 * A driven axle's differential: how the torque given to the axle divides between
 * its two wheels, and what the two then do over the step. Open, each takes half.
 * A lock moves torque from the faster wheel to the slower one until both end the
 * step at one speed, as far as its limit goes.
 */
import { STEP } from './physicsWorld'
import { createNearSearch } from './rootFinder'

/** The most an axle's lock moves from one wheel to the other at half lock, in N·m. */
const HALF_LOCK_TORQUE = 300
/** How closely the two wheels' torques add up to the axle's, in N·m. */
const TOLERANCE = 1e-5

/** What a wheel does over a step: how fast it ends it and what the ground gives its tyre. */
export interface WheelStep {
  /** rad/s */
  spinSpeed: number
  /** N, forwards and to the left. */
  longitudinal: number
  lateral: number
}

/** One wheel over the coming step. Nothing here changes it. */
export interface AxleWheel {
  /** rad/s, at the start of the step. */
  spinSpeed: number
  /** With a drive torque on it, in N·m. */
  withTorque(drive: number): WheelStep
  /**
   * The other way round: at this speed at the end of the step, and the drive torque
   * that takes. At rest the brake holds any drive within its torque of that one.
   */
  atSpeed(spinSpeed: number): WheelStep & { drive: number }
  /** N·m */
  brake: number
  /** The most torque the ground and the brake together can put against it, in N·m. */
  resistance: number
  wheelInertia: number
}

export type Axle = readonly [AxleWheel, AxleWheel]

export interface AxleStep {
  wheels: readonly [WheelStep, WheelStep]
  /** The two wheels' mean, in rad/s. */
  spinSpeed: number
}

const stepOf = (left: WheelStep, right: WheelStep): AxleStep => ({
  wheels: [left, right],
  spinSpeed: (left.spinSpeed + right.spinSpeed) / 2,
})

const lockTorque = (lock: number) =>
  lock < 1 ? (HALF_LOCK_TORQUE * lock) / (1 - lock) : Infinity

export function createDifferential(lock: number) {
  let limit = lockTorque(lock)
  /** Which way the lock was at its limit last time: 1 or -1, or 0 if it was not. */
  let atLimit = 0
  /** The two wheels' one speed last time, and the axle torque that took. */
  let last = { spin: 0, torque: 0 }
  let search: ReturnType<typeof createNearSearch> | null = null
  /** The last split: the clutch search ends on the torque it asked for last. */
  let cached: { axle: Axle; torque: number; result: AxleStep } | null = null

  /** Half the torque each, with some of it moved from the left wheel to the right. */
  const give = ([left, right]: Axle, torque: number, moved: number) =>
    stepOf(left.withTorque(torque / 2 - moved), right.withTorque(torque / 2 + moved))

  /**
   * The one speed at which the two wheels take the axle's torque between them.
   * The torque a speed takes only changes from step to step, so the last search's
   * end, moved along its slope to the new torque, is usually close to the answer.
   */
  function commonSpeed([left, right]: Axle, torque: number) {
    // Neither ground nor brake gives more than its resistance, which bounds the speed.
    const perTorque = STEP / (left.wheelInertia + right.wheelInertia)
    const from = (left.spinSpeed + right.spinSpeed) / 2
    const reach = left.resistance + right.resistance
    // The wheels' inertia alone is the least the torque can grow with the speed.
    search ??= createNearSearch(1 / perTorque, TOLERANCE)
    const spin = search.find(
      (x) => left.atSpeed(x).drive + right.atSpeed(x).drive - torque,
      last.spin + (torque - last.torque) / search.slope(),
      from + perTorque * (torque - reach),
      from + perTorque * (torque + reach),
    )
    last = { spin, torque }
    return spin
  }

  /**
   * Both wheels at one speed, and how much torque that moves from the left one to
   * the right.
   */
  function lockUp([left, right]: Axle, torque: number) {
    const half = torque / 2
    // Held at rest by the brakes, with as little moved across as that takes.
    if (left.brake > 0) {
      const [a, b] = [left.atSpeed(0), right.atSpeed(0)]
      if (Math.abs(torque - a.drive - b.drive) <= left.brake + right.brake) {
        const least = Math.max(b.drive - right.brake - half, half - a.drive - left.brake)
        const most = Math.min(b.drive + right.brake - half, half - a.drive + left.brake)
        return { moved: Math.min(most, Math.max(least, 0)), step: stepOf(a, b) }
      }
    }
    const spin = commonSpeed([left, right], torque)
    const [a, b] = [left.atSpeed(spin), right.atSpeed(spin)]
    return { moved: half - a.drive, step: stepOf(a, b) }
  }

  function locked(axle: Axle, torque: number): AxleStep {
    // A lock that was at its limit most likely still is: the wheel it takes from
    // stays faster.
    if (atLimit !== 0) {
      const step = give(axle, torque, atLimit * limit)
      if ((step.wheels[0].spinSpeed - step.wheels[1].spinSpeed) * atLimit > 0) return step
    }
    const { moved, step } = lockUp(axle, torque)
    atLimit = Math.abs(moved) > limit ? Math.sign(moved) : 0
    return atLimit === 0 ? step : give(axle, torque, atLimit * limit)
  }

  function split(axle: Axle, torque: number): AxleStep {
    // Open, the wheels themselves remember what they were last asked.
    if (limit === 0) return give(axle, torque, 0)
    if (cached?.axle !== axle || cached.torque !== torque) {
      cached = { axle, torque, result: locked(axle, torque) }
    }
    return cached.result
  }

  /** Takes another lock. The same one changes nothing. */
  function adjust(next: number) {
    if (lockTorque(next) === limit) return
    limit = lockTorque(next)
    // Which way the old lock was at its limit says nothing about the new one.
    atLimit = 0
    cached = null
  }

  return Object.assign(split, { adjust })
}
