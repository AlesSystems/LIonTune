/** The Automatic: which gear it wants, from the wheels, the road speed and the pedals. */
import { allowedShare, boosted, shiftPoints, torquePerVolume, type SteadyBoost } from './engine'
import { GRAVITY, ROLLING_SPEED, STEP } from './physicsWorld'
import { frontShare, fromRpm, type Setup } from './setup'

/** With the pedal up, it changes down below this engine speed. */
const LOW_SPEED = fromRpm(1400)
/** With the pedal down, only if the engine lands this far under the lower gear's Shift point. */
const CHANGE_DOWN_MARGIN = 0.85
/** and only if that gear can use this much more push than the one engaged. */
const WORTH_CHANGING = 1.1
/** Gears that can use this share of the best one's push are as good, and the highest is taken. */
const AS_GOOD = 0.95
/**
 * A change up came from wheelspin if the road speed alone would turn the engine
 * at less than this share of the Shift point. Normal tyre slip takes 2 to 3 %.
 */
const SPUN_UP = 0.95
/**
 * After a change up caused by wheelspin, the pedal doesn't bring a lower gear back
 * until the road speed has changed by this share, and by at least this many m/s.
 * Otherwise a spinning inside wheel, which makes it change up and then stops
 * spinning, would send it back and forth. Wheelspin only affects the choice of
 * gear, never the engine's torque.
 */
const ROAD_SPEED_CHANGE = 0.25
const LEAST_ROAD_SPEED_CHANGE = 3
/** Above this acceleration sideways, in m/s², the tyres are busy cornering. */
const CORNERING = 1
/** Steering across from one side to the other takes less than this, in s, so it is still a turn. */
const STRAIGHT_FOR = 0.3
/** The driven wheels no longer spin once they turn less than this much faster than the road. */
const GRIPPING = 1.1

export interface Rolling {
  /** The driven wheels' spin speed, each axle weighted by its share of the torque, in rad/s. */
  driven: number
  /** The fastest forward spin speed of all four wheels, in rad/s, or 0. */
  fastest: number
  /** The Sedan's speed over the ground, in m/s. */
  road: number
  /** Its acceleration sideways, in m/s². */
  cornering: number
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

export function createAutomatic(initial: Setup, steadyBoost: SteadyBoost) {
  let setup = initial
  let points: number[] = []
  let tyrePush = 0
  let efficiency = 0
  /** Takes other values, and keeps what it remembers of the drive. */
  function adjust(next: Setup) {
    setup = next
    points = shiftPoints(setup, steadyBoost)
    tyrePush = mostPush(setup)
    efficiency = 1 - setup.drivetrainLoss[setup.drivetrain]
  }
  adjust(initial)
  /** Turns of the engine for each turn of the driven wheels. */
  const overall = (gear: number) => setup.gearRatios[gear - 1]! * setup.finalDrive

  /**
   * What cornering leaves of that push, in N: the tyres share Peak grip between
   * pushing and turning.
   */
  const pushLeft = (cornering: number) =>
    tyrePush * Math.sqrt(Math.max(0, 1 - (cornering / (setup.peakGrip * GRAVITY)) ** 2))
  /**
   * What the engine pushes with in a gear with the wheels at this spin speed, in N,
   * at full throttle and settled boost. In 1st the clutch holds the engine at the
   * launch speed, in the others it turns no slower than idle.
   */
  function enginePush(gear: number, spin: number) {
    const floor = gear === 1 ? setup.launchSpeed : setup.idleSpeed
    const speed = Math.min(setup.engineSpeedLimit, Math.max(floor, spin * overall(gear)))
    const torque =
      torquePerVolume(setup, speed) *
      setup.displacement *
      boosted(steadyBoost(speed)) *
      allowedShare(setup, gear)
    return (torque * overall(gear) * efficiency) / setup.wheelRadius
  }
  /** As much of that as the tyres can carry, so what the gear can really use. */
  const usablePush = (gear: number, spin: number) => Math.min(tyrePush, enginePush(gear, spin))

  /**
   * Road speed at the last change up, if wheelspin caused it, or null once that
   * speed has changed enough or the turn it happened in is over.
   */
  let spunUpAt: number | null = null
  /**
   * The pedal chose the gear engaged: by changing down to it, or by being pressed
   * in it while the Sedan rolled. On a straight, wheelspin then changes up only if
   * the next gear can use as much push, as otherwise it would be straight back. In a
   * turn it always does: the inside wheel could spin at the limit for as long as the
   * turn lasts.
   */
  let chosen = false
  let wasPressed = false
  /**
   * Wheelspin has changed up since the pedal was pressed. Until it is lifted, or the
   * turn it happened in is over, no gear that would push harder than the tyres can
   * carry is taken: it would most likely spin its way out again, as in a launch
   * while the boost builds. Nor, while cornering, one that pushes harder than the
   * grip left over from turning.
   */
  let spunWhilePressed = false
  /** Seconds since the Sedan last cornered. */
  let straightFor = Infinity
  /** The last wheelspin change up came in a turn, so coming out of it ends its hold. */
  let spunInTurn = false

  /**
   * The gear for the next step, given the one engaged. It changes up by the
   * driven wheels, so wheelspin counts. It changes down by the fastest wheel, so
   * that rear wheels locked by the handbrake don't pick 1st at speed.
   */
  function nextGear(gear: number, pressed: boolean, rolling: Rolling) {
    const { driven, fastest, road, cornering } = rolling
    const enough = Math.max(LEAST_ROAD_SPEED_CHANGE, ROAD_SPEED_CHANGE * (spunUpAt ?? 0))
    if (spunUpAt !== null && Math.abs(road - spunUpAt) > enough) spunUpAt = null
    chosen = pressed && (chosen || (!wasPressed && road > ROLLING_SPEED))
    wasPressed = pressed
    if (!pressed) spunWhilePressed = false

    straightFor = cornering > CORNERING ? 0 : straightFor + STEP
    const turning = straightFor < STRAIGHT_FOR
    if (spunInTurn && !turning && driven * setup.wheelRadius < GRIPPING * road) {
      spunInTurn = false
      spunUpAt = null
      spunWhilePressed = false
    }

    /** The driven wheels' speed if they didn't slip. */
    const rolled = road / setup.wheelRadius
    /** The road speed alone is well short of a change up. */
    const spinning = rolled * overall(gear) < SPUN_UP * points[gear - 1]!
    const past = driven * overall(gear) > points[gear - 1]!
    const better =
      chosen && !turning && spinning && usablePush(gear, rolled) > usablePush(gear + 1, rolled)
    if (past && !better) {
      let higher = gear + 1
      while (driven * overall(higher) >= points[higher - 1]!) higher++
      spunUpAt = spinning ? road : null
      spunInTurn = spinning && turning
      spunWhilePressed ||= spinning && pressed
      chosen = false
      return higher
    }
    if (pressed) {
      if (spunUpAt !== null) return gear
      /** What each lower gear can use, or nothing if it would soon change up again. */
      const pushes = points.slice(0, gear - 1).map((point, i) => {
        const soon = fastest * overall(i + 1) > CHANGE_DOWN_MARGIN * point
        const tooMuch =
          (spunWhilePressed || cornering > CORNERING) &&
          enginePush(i + 1, fastest) > pushLeft(cornering)
        return soon || tooMuch ? 0 : usablePush(i + 1, fastest)
      })
      const best = Math.max(0, ...pushes)
      if (best > WORTH_CHANGING * usablePush(gear, fastest)) {
        chosen = true
        return pushes.findLastIndex((push) => push >= AS_GOOD * best) + 1
      }
    } else if (gear > 1 && fastest * overall(gear) < LOW_SPEED) {
      let lower = gear - 1
      while (lower > 1 && fastest * overall(lower) <= LOW_SPEED) lower--
      return lower
    }
    return gear
  }

  return Object.assign(nextGear, { adjust })
}
