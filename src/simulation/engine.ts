/** The engine's curves, and the Shift points that follow from them. */
import { fromRpm, type Setup } from './setup'

/** Full-throttle torque for each m³ of displacement, in N·m, at an engine speed in rad/s. */
export function torquePerVolume({ torqueCurve }: Setup, speed: number) {
  const above = torqueCurve.findIndex((point) => point.speed >= speed)
  if (above === 0) return torqueCurve[0]!.torque
  // Past the last point the last section carries on, down to no torque at all, so
  // that a higher engine speed limit is not free power.
  const end = above < 0 ? torqueCurve.length - 1 : above
  const from = torqueCurve[end - 1]!
  const to = torqueCurve[end]!
  const torque =
    from.torque + ((to.torque - from.torque) * (speed - from.speed)) / (to.speed - from.speed)
  return Math.max(0, torque)
}

/** 1 bar in Pa: this much boost doubles the engine's torque. */
export const BAR = 100_000

/** How many times the unboosted torque the engine gives with this boost, in Pa. */
export const boosted = (boost: number) => 1 + boost / BAR

/** The boost that full throttle settles at, in Pa, at an engine speed in rad/s. */
export type SteadyBoost = (speed: number) => number

export interface PeakFigures {
  /** N·m at the engine, before drivetrain loss. */
  torque: number
  /** W at the engine. */
  power: number
}

/**
 * The most torque and the most power the engine gives at full throttle, with boost
 * fully built, at any engine speed up to and including the limit.
 */
export function peakFigures(setup: Setup, steadyBoost: SteadyBoost): PeakFigures {
  const { idleSpeed, engineSpeedLimit: limit } = setup
  // The curve's points, and speeds between, as rising boost can move a peak off them.
  const speeds = setup.torqueCurve.map((point) => point.speed).filter((s) => s < limit)
  for (let s = idleSpeed; s < limit; s += fromRpm(10)) speeds.push(s)
  speeds.push(limit)
  let torque = 0
  let power = 0
  for (const speed of speeds) {
    const here =
      setup.displacement * torquePerVolume(setup, speed) * boosted(steadyBoost(speed))
    torque = Math.max(torque, here)
    power = Math.max(power, here * speed)
  }
  return { torque, power }
}

/** Share of the engine's torque the ECU allows in a gear, -1 being reverse. */
export const allowedShare = ({ powerDelivery }: Setup, gear: number) =>
  gear === 1 ? powerDelivery : gear === 2 ? (powerDelivery + 1) / 2 : 1

/**
 * For each gear, from 1st, the engine speed above which the Automatic changes
 * up: the highest at which the gear still pulls harder than the next does at the
 * same road speed. It stays a little short of the limit, and no lower than the
 * launch speed. The top gear has none.
 */
export function shiftPoints(setup: Setup, steadyBoost: SteadyBoost): number[] {
  const highest = setup.engineSpeedLimit - fromRpm(100)
  const spacing = fromRpm(10)
  return setup.gearRatios.map((ratio, i) => {
    const next = setup.gearRatios[i + 1]
    if (next === undefined) return Infinity
    const pull = (speed: number, gear: number, gearRatio: number) =>
      torquePerVolume(setup, speed) *
      boosted(steadyBoost(speed)) *
      allowedShare(setup, gear) *
      gearRatio
    const harder = (speed: number) =>
      pull(speed, i + 1, ratio) > pull((speed * next) / ratio, i + 2, next)

    let low = highest
    while (!harder(low)) {
      low -= spacing
      if (low <= setup.launchSpeed) return setup.launchSpeed
    }
    if (low === highest) return highest
    let high = low + spacing
    for (let j = 0; j < 30; j++) {
      const middle = (low + high) / 2
      if (harder(middle)) low = middle
      else high = middle
    }
    return low
  })
}
