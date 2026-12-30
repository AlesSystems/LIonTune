/**
 * Engine, clutch, Automatic gearbox and open differential, from the pedal to the
 * drive torque on each rear wheel.
 *
 * Seen through 1st gear, the engine's inertia is about ten times the wheels', so
 * a clutch torque worked out from last step's speeds would oscillate. Instead the
 * torque is solved so that both sides of the clutch end the step at one speed.
 */
import { allowedShare, shiftPoints, torquePerVolume } from './engine'
import { STEP } from './physicsWorld'
import { fromRpm, type Setup } from './setup'

/** The engine stays cut until it has dropped this far below the limit. */
const LIMITER_DROP = fromRpm(150)
/** Most torque the clutch carries, as a multiple of the engine's peak. */
const CLUTCH_CAPACITY = 1.5
/** The clutch opens rather than let the wheels turn the engine further past its limit. */
const OVER_REV = 1.02
/** With the pedal up, the Automatic changes down below this engine speed. */
const LOW_SPEED = fromRpm(1400)
/** A lower gear is only worth taking if the engine lands this far under its Shift point. */
const KICKDOWN_MARGIN = 0.9
/** Seconds after changing up in which the pedal can't change down again. */
const UPSHIFT_HOLD = 1
/**
 * A lower gear left again within this many seconds only spun the wheels. The
 * pedal then doesn't ask for a lower gear again until it is released, or until
 * the road speed has changed by this share.
 */
const FAILED_KICKDOWN = 3
const NEW_SPEED = 0.25
/** Reverse drive fades out over this much speed, in m/s, below the reverse top speed. */
const REVERSE_FADE = 0.5
/** How closely the two sides of a closed clutch match, in rad/s. */
const TOLERANCE = 1e-7

export interface PowertrainControls {
  /** 0 to 1, as are brake and handbrake. */
  throttle: number
  /** Reverse gear is wanted. */
  reverse: boolean
  brake: number
  handbrake: number
}

export interface PowertrainState {
  /** 1 and up, or -1 in reverse. A new gear shows as soon as the change starts. */
  gear: number
  /** A change of gear is in progress, with no drive. */
  shifting: boolean
  /** rad/s */
  engineSpeed: number
  /** N·m at the crank in the last step, negative when the engine resists. */
  engineTorque: number
  /** rad/s */
  engineSpeedLimit: number
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

export function createPowertrain(setup: Setup) {
  const { idleSpeed: idle, engineSpeedLimit: limit, engineInertia: inertia } = setup
  const points = shiftPoints(setup)
  const capacity =
    CLUTCH_CAPACITY *
    setup.displacement *
    Math.max(...setup.torqueCurve.map((point) => point.torque))
  const efficiency = 1 - setup.drivetrainLoss
  const shiftLength = Math.round(setup.shiftTime / STEP)

  let gear = 1
  /** Steps left of the change of gear in progress. */
  let shiftSteps = 0
  let shifting = false
  let sinceUpshift = Infinity
  let sinceKickdown = Infinity
  /** Road speed in m/s at which the last kickdown failed, or null. */
  let failedAt: number | null = null
  let engineSpeed = idle
  let engineTorque = 0
  /** The pedal as the engine has followed it. */
  let response = 0
  let limiting = false
  /** The last step's, where the next search starts. */
  let clutchTorque = 0

  /** Turns of the engine for each turn of the driven wheels, negative in reverse. */
  const overall = (g: number) =>
    (g < 0 ? -setup.reverseRatio : setup.gearRatios[g - 1]!) * setup.finalDrive

  /**
   * The Automatic. It changes up by the driven wheels, so wheelspin counts. It
   * changes down by the fastest wheel rolling forwards, so that rear wheels
   * locked by the handbrake don't pick 1st at speed.
   */
  function wantedGear(
    controls: PowertrainControls,
    driven: number,
    fastest: number,
    roadSpeed: number,
  ) {
    if (controls.reverse) return -1
    if (gear < 0) return 1
    if (driven * overall(gear) > points[gear - 1]!) {
      let higher = gear + 1
      while (driven * overall(higher) >= points[higher - 1]!) higher++
      return higher
    }
    const pressed = controls.throttle > 0 && controls.brake === 0
    if (
      failedAt !== null &&
      (!pressed || Math.abs(roadSpeed - failedAt) > NEW_SPEED * failedAt)
    ) {
      failedAt = null
    }
    if (pressed) {
      if (sinceUpshift < UPSHIFT_HOLD || failedAt !== null) return gear
      for (let lower = 1; lower < gear; lower++) {
        if (fastest * overall(lower) <= KICKDOWN_MARGIN * points[lower - 1]!) return lower
      }
    } else if (gear > 1 && fastest * overall(gear) < LOW_SPEED) {
      let lower = gear - 1
      while (lower > 1 && fastest * overall(lower) <= LOW_SPEED) lower--
      return lower
    }
    return gear
  }

  /** The engine on its own for a step, with the clutch open. */
  function freeRev() {
    engineSpeed = clamp(engineSpeed + (STEP * engineTorque) / inertia, idle, limit)
  }

  /**
   * The clutch torque between lo and hi at which the clutch's two sides end the
   * step at the same speed. excess, the gearbox side's speed less the engine's,
   * rises with the torque. If it can't reach zero the clutch slips at a bound.
   */
  function solveClutch(excess: (torque: number) => number, lo: number, hi: number) {
    const guess = clamp(clutchTorque, lo, hi)
    const atGuess = excess(guess)
    if (Math.abs(atGuess) <= TOLERANCE) return guess
    const bound = atGuess < 0 ? hi : lo
    if (guess === bound) return bound
    const atBound = excess(bound)
    if (atGuess < 0 ? atBound <= 0 : atBound >= 0) return bound

    let [a, atA, b, atB] =
      atGuess < 0 ? [guess, atGuess, bound, atBound] : [bound, atBound, guess, atGuess]
    /** Which end moved last, for the Illinois correction. */
    let moved = 0
    let middle = guess
    for (let i = 0; i < 60; i++) {
      // False position, then plain halving if it has not settled by then.
      middle = i < 20 ? (a * atB - b * atA) / (atB - atA) : (a + b) / 2
      const value = excess(middle)
      // A tyre breaking loose makes a jump, where only the bracket can close.
      if (Math.abs(value) <= TOLERANCE || b - a <= 1e-9) break
      if (value < 0) {
        a = middle
        atA = value
        if (moved < 0) atB /= 2
        moved = -1
      } else {
        b = middle
        atB = value
        if (moved > 0) atA /= 2
        moved = 1
      }
    }
    return middle
  }

  /**
   * Advances one step and returns the drive torque on each rear wheel, in N·m.
   * spins are all four wheels' speeds, front left first, and roadSpeed is the
   * Sedan's own over the ground, in m/s. rearSpinAfter gives the
   * speed the two rear wheels would end the step at, on average, with a drive
   * torque on each.
   */
  function step(
    controls: PowertrainControls,
    spins: readonly number[],
    roadSpeed: number,
    rearSpinAfter: (torque: number) => number,
  ): number {
    response +=
      (controls.throttle - response) * (1 - Math.exp(-STEP / setup.throttleResponse))
    const driven = (spins[2]! + spins[3]!) / 2

    sinceUpshift += STEP
    sinceKickdown += STEP
    if (shiftSteps === 0) {
      const wanted = wantedGear(controls, driven, Math.max(0, ...spins), roadSpeed)
      if (wanted !== gear) {
        if (gear > 0 && wanted > gear) {
          sinceUpshift = 0
          if (sinceKickdown < FAILED_KICKDOWN) failedAt = roadSpeed
        } else if (controls.throttle > 0) sinceKickdown = 0
        gear = wanted
        shiftSteps = shiftLength
      }
    }

    let throttle = response
    if (gear < 0) {
      // By the faster wheel, so neither spins far past the reverse top speed.
      const backwards = -Math.min(spins[2]!, spins[3]!) * setup.wheelRadius
      throttle *= clamp((setup.reverseTopSpeed - backwards) / REVERSE_FADE, 0, 1)
    }

    if (engineSpeed >= limit) limiting = true
    else if (engineSpeed <= limit - LIMITER_DROP) limiting = false
    const fuelled = limiting ? 0 : throttle
    const full =
      torquePerVolume(setup, engineSpeed) * setup.displacement * allowedShare(setup, gear)
    const resisting =
      setup.engineBraking *
      setup.displacement *
      Math.max(0, (engineSpeed - idle) / (limit - idle))
    engineTorque = fuelled * full - (1 - fuelled) * resisting

    const ratio = overall(gear)
    shifting = shiftSteps > 0
    if (shifting) {
      // No drive, while the engine is brought to the new gear's speed. With the
      // handbrake on, the clutch stays open and the engine stays with the pedal.
      if (controls.handbrake > 0) freeRev()
      else {
        engineSpeed += (clamp(driven * ratio, idle, limit) - engineSpeed) / shiftSteps
        engineTorque = 0
      }
      shiftSteps--
      clutchTorque = 0
      return 0
    }

    // Braking opens the clutch, so that engine braking can't lock the rear tyres.
    if (controls.handbrake > 0 || controls.brake > 0 || driven * ratio > OVER_REV * limit) {
      freeRev()
      clutchTorque = 0
      return 0
    }

    // The slipping clutch takes no more than leaves the engine at this speed. It
    // follows the pedal rather than the reverse fade, and gives up the speed the
    // engine has to spare only while the pedal is not coming up: otherwise
    // lifting off, or nearing the reverse top speed, would dump it into the wheels.
    const floor = gear === 1 || gear < 0 ? idle + response * (setup.launchSpeed - idle) : idle
    const spare = (inertia * (engineSpeed - floor)) / STEP
    const most = clamp(
      engineTorque + (controls.throttle >= response ? spare : Math.min(0, spare)),
      0,
      capacity,
    )
    const engineAfter = (clutch: number) =>
      engineSpeed + (STEP * (engineTorque - clutch)) / inertia
    // Equal on both wheels: an open differential. Losses always oppose.
    const wheelTorque = (clutch: number) =>
      (clutch * ratio * (clutch >= 0 ? efficiency : 1 / efficiency)) / 2

    clutchTorque = solveClutch(
      (clutch) => ratio * rearSpinAfter(wheelTorque(clutch)) - engineAfter(clutch),
      -capacity,
      most,
    )
    // Never below idle: the engine can't stall.
    engineSpeed = clamp(engineAfter(clutchTorque), idle, OVER_REV * limit)
    return wheelTorque(clutchTorque)
  }

  const read = (): PowertrainState => ({
    gear,
    shifting,
    engineSpeed,
    engineTorque,
    engineSpeedLimit: limit,
  })

  return { step, read }
}
