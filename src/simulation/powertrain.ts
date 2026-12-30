/**
 * Engine, turbo, clutch, gearbox, Torque split and differentials, from the pedal to
 * what each wheel does with the drive torque it gets.
 *
 * Seen through 1st gear, the engine's inertia is about ten times the wheels', so
 * a clutch torque worked out from last step's speeds would oscillate. Instead the
 * torque is solved so that both sides of the clutch end the step at one speed.
 */
import { createAutomatic, type Rolling } from './automatic'
import { createDifferential, type Axle, type AxleStep } from './differential'
import { allowedShare, boosted, peakFigures, torquePerVolume } from './engine'
import { ROLLING_SPEED, STEP, STOPPED_SPEED } from './physicsWorld'
import { createNearSearch, findRoot } from './rootFinder'
import { frontShare, fromRpm, type Setup } from './setup'
import { createTurbo } from './turbo'

/** The engine stays cut until it has dropped this far below the limit. */
const LIMITER_DROP = fromRpm(150)
/** Most torque the clutch carries, as a multiple of the engine's peak. */
const CLUTCH_CAPACITY = 1.5
/** The clutch opens rather than let the wheels turn the engine further past its limit. */
const OVER_REV = 1.02
/** Reverse drive fades out over this much speed, in m/s, below the reverse top speed. */
const REVERSE_FADE = 0.5
/** The clutch was closed if its two sides ended the last step within this, in rad/s. */
const CLOSED = 1e-3
/** How closely the search for the clutch torque matches them, in rad/s. */
const TOLERANCE = 1e-7

export interface PowertrainControls {
  /** 0 to 1, as are brake and handbrake. */
  throttle: number
  /** Reverse gear is wanted. */
  reverse: boolean
  brake: number
  handbrake: number
  /** The player chooses the gear. */
  manual: boolean
  /** A press of a shift key in this step: 1 for up, -1 for down. */
  shift: -1 | 0 | 1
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
  /** Pa above atmosphere. */
  boost: number
  /** rad/s */
  engineSpeedLimit: number
}

export interface Axles {
  front: Axle
  rear: Axle
}

/** What each axle's left and right wheel do over the step. */
export interface DrivenStep {
  front: AxleStep['wheels']
  rear: AxleStep['wheels']
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

export function createPowertrain(initial: Setup) {
  let setup = initial
  const { idleSpeed: idle, engineInertia: inertia } = setup
  const turbo = createTurbo(setup)
  let nextGear = createAutomatic(setup, turbo.steady)
  // What follows from the values, worked out again by a Live adjustment.
  let limit = 0
  let capacity = 0
  let efficiency = 0
  let toFront = 0
  /** The front and then the rear, with the share of the torque each gets. */
  const axles = [0, 1].map(() => ({ share: 0, split: createDifferential(0) }))
  /**
   * With a lock, each try of a clutch torque has a search of its own inside it, so
   * fewer tries are worth it. The engine's inertia alone is the least the excess
   * can grow with the torque.
   */
  let clutchSearch: ReturnType<typeof createNearSearch> | null = null
  function derive() {
    limit = setup.engineSpeedLimit
    capacity = CLUTCH_CAPACITY * peakFigures(setup, turbo.steady).torque
    efficiency = 1 - setup.drivetrainLoss[setup.drivetrain]
    toFront = frontShare(setup)
    for (const [i, axle] of axles.entries()) {
      axle.share = i === 0 ? toFront : 1 - toFront
      // A differential lock only acts on an axle the engine drives.
      axle.split.adjust(axle.share > 0 ? setup.differentialLock : 0)
    }
    if (setup.differentialLock === 0) clutchSearch = null
    else clutchSearch ??= createNearSearch(STEP / inertia, TOLERANCE)
  }
  derive()
  const shiftLength = Math.round(setup.shiftTime / STEP)

  let gear = 1
  /** Steps left of the change of gear in progress. */
  let shiftSteps = 0
  let shifting = false
  /**
   * A Live adjustment has changed, during this change of gear, what the engine is
   * brought to: the gearing, the driven wheels or the RPM limit.
   */
  let retargeted = false
  /** The Sedan has been rolling and has not come to a stop since. */
  let rolled = false
  let wasManual = false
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
   * The gear the player's press asks for. A lower one is refused if it would turn
   * the engine past its limit at this wheel speed, in rad/s.
   */
  function shifted(press: number, spin: number) {
    if (press > 0) return Math.min(setup.gearRatios.length, gear + 1)
    const overRevs = gear > 1 && spin * overall(gear - 1) > limit
    return press < 0 && gear > 1 && !overRevs ? gear - 1 : gear
  }

  /**
   * Only a lowered limit leaves the engine faster than the clutch ever lets it get.
   * Its speed then falls from where it is, not to the limit in one step.
   */
  const overRevving = () => engineSpeed > OVER_REV * limit

  /** The engine on its own for a step, with the clutch open. */
  function freeRev() {
    const most = overRevving() ? engineSpeed : limit
    engineSpeed = clamp(engineSpeed + (STEP * engineTorque) / inertia, idle, most)
  }

  /** The gear wanted now: by the direction of travel, the player or the Automatic. */
  function chooseGear(
    controls: PowertrainControls,
    { driven, spins, road, cornering }: Omit<Rolling, 'fastest'> & { spins: readonly number[] },
    stopped: boolean,
  ) {
    const free = shiftSteps === 0
    if (controls.reverse) return free ? -1 : gear
    if (gear < 0) return free ? 1 : gear
    if (controls.manual) {
      if (stopped) return 1
      // By the road speed too, as locked wheels would let an over-revving gear
      // through. Not by the fastest wheel: a spinning inside one would refuse a gear.
      // Also during a change of gear, which then starts again for the new one.
      return shifted(controls.shift, Math.max(driven, road / setup.wheelRadius))
    }
    if (!free) return gear
    const pressed = controls.throttle > 0 && controls.brake === 0
    const fastest = Math.max(0, ...spins)
    return nextGear(gear, pressed, { driven, fastest, road, cornering })
  }

  /**
   * Advances one step and returns what each wheel does over it. roadSpeed is the
   * Sedan's own over the ground, in m/s, and cornering its acceleration sideways,
   * in m/s².
   */
  function step(
    controls: PowertrainControls,
    wheels: Axles,
    roadSpeed: number,
    cornering: number,
  ): DrivenStep {
    const both = [wheels.front, wheels.rear]
    const spins = both.flatMap(([left, right]) => [left.spinSpeed, right.spinSpeed])
    /** The driven wheels' speeds, weighted by the share of torque each axle gets. */
    const driven = axles.reduce(
      (sum, { share }, i) => sum + (share * (both[i]![0].spinSpeed + both[i]![1].spinSpeed)) / 2,
      0,
    )
    /** Each axle's differential divides the torque the axle is given. */
    const divide = (axleTorque: number) => {
      const [front, rear] = axles.map(({ share, split }, i) => split(both[i]!, share * axleTorque))
      return {
        front: front!,
        rear: rear!,
        /** The speed the gearbox's side of the clutch would end the step at, before gearing. */
        spinSpeed: toFront * front!.spinSpeed + (1 - toFront) * rear!.spinSpeed,
      }
    }
    /** With the clutch open, a lock still ties an axle's wheels together. */
    const undriven = (): DrivenStep => {
      const { front, rear } = divide(0)
      return { front: front.wheels, rear: rear.wheels }
    }

    response +=
      (controls.throttle - response) * (1 - Math.exp(-STEP / setup.throttleResponse))
    if (roadSpeed > ROLLING_SPEED) rolled = true
    const stopped = rolled && roadSpeed < STOPPED_SPEED
    if (stopped) rolled = false
    // The Automatic starts afresh when it takes over again.
    if (wasManual && !controls.manual) nextGear = createAutomatic(setup, turbo.steady)
    wasManual = controls.manual

    const wanted = chooseGear(controls, { driven, spins, road: roadSpeed, cornering }, stopped)
    if (wanted !== gear) {
      gear = wanted
      shiftSteps = shiftLength
      retargeted = false
    }

    let throttle = response
    if (gear < 0) {
      // By the fastest driven wheel, so none spins far past the reverse top speed.
      const drivenSpins = axles.flatMap(({ share }, i) =>
        share > 0 ? [both[i]![0].spinSpeed, both[i]![1].spinSpeed] : [],
      )
      const backwards = -Math.min(...drivenSpins) * setup.wheelRadius
      throttle *= clamp((setup.reverseTopSpeed - backwards) / REVERSE_FADE, 0, 1)
    }

    if (engineSpeed >= limit) limiting = true
    else if (engineSpeed <= limit - LIMITER_DROP) limiting = false
    // The turbo follows the pedal and not the limiter or a shift, so that their
    // short cuts don't lose boost.
    const boost = turbo.step(engineSpeed, controls.brake > 0 ? 0 : response)
    // The brake cuts the engine at once, while the accelerator is still being released.
    const fuelled = limiting || controls.brake > 0 ? 0 : throttle
    const full =
      torquePerVolume(setup, engineSpeed) * setup.displacement * allowedShare(setup, gear)
    const resisting =
      setup.engineBraking *
      setup.displacement *
      Math.max(0, (engineSpeed - idle) / (limit - idle))
    // Boost raises only the driving torque.
    engineTorque = fuelled * full * boosted(boost) - (1 - fuelled) * resisting

    const ratio = overall(gear)
    // The handbrake holds the rear wheels, so the engine lets go of them.
    const handbrakeOpensClutch = controls.handbrake > 0 && toFront < 1
    shifting = shiftSteps > 0
    if (shifting) {
      // No drive, while the engine is brought to the new gear's speed. With the
      // handbrake opening the clutch, the engine stays with the pedal instead.
      // So does one past a lowered limit, if the new gear would leave it there too.
      if (handbrakeOpensClutch || (overRevving() && driven * ratio > limit)) freeRev()
      else {
        let change = (clamp(driven * ratio, idle, limit) - engineSpeed) / shiftSteps
        // New gearing or a new limit in a shift can leave more to make up than the
        // steps left allow for. No faster than the clutch could, so no jump.
        if (retargeted) {
          const most = (STEP * capacity) / inertia
          change = clamp(change, -most, most)
        }
        engineSpeed += change
        engineTorque = 0
      }
      shiftSteps--
      clutchTorque = 0
      return undriven()
    }

    if (handbrakeOpensClutch || driven * ratio > OVER_REV * limit) {
      freeRev()
      clutchTorque = 0
      return undriven()
    }

    // The slipping clutch takes no more than leaves the engine at this speed, which
    // follows the pedal rather than the reverse fade. It gives up the speed the
    // engine has to spare only while closed or while the pedal is not coming up:
    // otherwise lifting off as the Sedan pulls away, or nearing the reverse top
    // speed, would dump that speed into the wheels.
    const floor = gear === 1 || gear < 0 ? idle + response * (setup.launchSpeed - idle) : idle
    const spare = (inertia * (engineSpeed - floor)) / STEP
    const closed = Math.abs(driven * ratio - engineSpeed) < CLOSED
    const givesSpare = closed || controls.throttle >= response
    const most = clamp(engineTorque + (givesSpare ? spare : Math.min(0, spare)), 0, capacity)
    const engineAfter = (clutch: number) =>
      engineSpeed + (STEP * (engineTorque - clutch)) / inertia
    // Losses always oppose.
    const axleTorque = (clutch: number) =>
      clutch * ratio * (clutch >= 0 ? efficiency : 1 / efficiency)
    // In reverse the gearbox turns backwards, but the excess still rises with the torque.
    const excess = (clutch: number) =>
      ratio * divide(axleTorque(clutch)).spinSpeed - engineAfter(clutch)

    clutchTorque = clutchSearch
      ? clutchSearch.find(excess, clutchTorque, -capacity, most)
      : findRoot(excess, clutchTorque, -capacity, most, TOLERANCE)
    // Never below idle: the engine can't stall.
    const fastest = Math.max(OVER_REV * limit, engineSpeed)
    engineSpeed = clamp(engineAfter(clutchTorque), idle, fastest)
    const { front, rear } = divide(axleTorque(clutchTorque))
    return { front: front.wheels, rear: rear.wheels }
  }

  /** What fixes the engine speed that goes with the wheels' speeds. */
  const gearing = () =>
    [...setup.gearRatios.map((_, i) => overall(i + 1)), overall(-1), toFront].join()

  /** Takes other values, and keeps everything that is moving. */
  function adjust(next: Setup) {
    const [before, limited] = [gearing(), limit]
    setup = next
    // The turbo first, as what follows from the values counts its boost.
    turbo.adjust(setup)
    derive()
    nextGear.adjust(setup)
    if (gearing() !== before || limit !== limited) retargeted = true
  }

  const read = (): PowertrainState => ({
    gear,
    shifting,
    engineSpeed,
    engineTorque,
    boost: turbo.read(),
    engineSpeedLimit: limit,
  })

  return { step, read, adjust }
}
