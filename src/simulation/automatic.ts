/** The Automatic: which gear it wants, from the wheels, the road speed and the pedals. */
import { allowedShare, peakTorque, shiftPoints, type SteadyBoost } from './engine'
import { GRAVITY } from './physicsWorld'
import { frontShare, fromRpm, type Setup } from './setup'

/** With the pedal up, it changes down below this engine speed. */
const LOW_SPEED = fromRpm(1400)
/** With the pedal down, only if the engine lands this far under the lower gear's Shift point. */
const CHANGE_DOWN_MARGIN = 0.9
/**
 * A change up came from wheelspin if the road speed alone would turn the engine
 * at less than this share of the Shift point. Normal tyre slip takes 2 to 3 %.
 */
const SPUN_UP = 0.95
/**
 * After a change up caused by wheelspin, the pedal doesn't bring a lower gear back
 * until the road speed has changed by this share. Otherwise a spinning inside
 * wheel, which makes it change up and then stops spinning, would send it back and
 * forth. Wheelspin only affects the choice of gear, never the engine's torque.
 */
const ROAD_SPEED_CHANGE = 0.25

export interface Rolling {
  /** The driven wheels' spin speed, each axle weighted by its share of the torque, in rad/s. */
  driven: number
  /** The fastest forward spin speed of all four wheels, in rad/s, or 0. */
  fastest: number
  /** The Sedan's speed over the ground, in m/s. */
  road: number
}

/**
 * The most the driven tyres can push from a standstill, in N, weight transfer
 * included: an axle reaches Peak grip once its share of the push exceeds what the
 * weight left on it can give.
 */
function mostPush(setup: Setup) {
  const weight = setup.mass * GRAVITY
  const front = frontShare(setup)
  /** The share of the push that moves from the front axle to the rear. */
  const transfer = (setup.peakGrip * setup.cgHeight) / setup.wheelbase
  const limit = (share: number, atRest: number, divisor: number) =>
    share > 0 && divisor > 0 ? (setup.peakGrip * atRest) / divisor : Infinity
  return Math.min(
    limit(front, weight * setup.frontWeightShare, front + transfer),
    limit(1 - front, weight * (1 - setup.frontWeightShare), 1 - front - transfer),
  )
}

export function createAutomatic(setup: Setup, steadyBoost: SteadyBoost) {
  const points = shiftPoints(setup, steadyBoost)
  /** Turns of the engine for each turn of the driven wheels. */
  const overall = (gear: number) => setup.gearRatios[gear - 1]! * setup.finalDrive

  const tyrePush = mostPush(setup)
  const efficiency = 1 - setup.drivetrainLoss[setup.drivetrain]
  const peak = peakTorque(setup, steadyBoost)
  /** Whether a gear can pull without only spinning the wheels. */
  const grips = setup.gearRatios.map(
    (_, i) =>
      (peak * allowedShare(setup, i + 1) * overall(i + 1) * efficiency) /
        setup.wheelRadius <=
      tyrePush,
  )

  /**
   * Road speed at the last change up, if wheelspin caused it, or null once that
   * speed has changed enough.
   */
  let spunUpAt: number | null = null

  /**
   * The gear for the next step, given the one engaged. It changes up by the
   * driven wheels, so wheelspin counts. It changes down by the fastest wheel, so
   * that rear wheels locked by the handbrake don't pick 1st at speed.
   */
  return function nextGear(gear: number, pressed: boolean, { driven, fastest, road }: Rolling) {
    if (spunUpAt !== null && Math.abs(road - spunUpAt) > ROAD_SPEED_CHANGE * spunUpAt) {
      spunUpAt = null
    }

    if (driven * overall(gear) > points[gear - 1]!) {
      let higher = gear + 1
      while (driven * overall(higher) >= points[higher - 1]!) higher++
      const withoutSpin = (road / setup.wheelRadius) * overall(gear)
      spunUpAt = withoutSpin < SPUN_UP * points[gear - 1]! ? road : null
      return higher
    }
    if (pressed) {
      if (spunUpAt !== null) return gear
      for (let lower = 1; lower < gear; lower++) {
        const lands = fastest * overall(lower)
        if (grips[lower - 1] && lands <= CHANGE_DOWN_MARGIN * points[lower - 1]!) return lower
      }
    } else if (gear > 1 && fastest * overall(gear) < LOW_SPEED) {
      let lower = gear - 1
      while (lower > 1 && fastest * overall(lower) <= LOW_SPEED) lower--
      return lower
    }
    return gear
  }
}
