/** The engine's curves, and the Shift points that follow from them. */
import { fromRpm, type Setup } from './setup'

/** Full-throttle torque for each m³ of displacement, in N·m, at an engine speed in rad/s. */
export function torquePerVolume({ torqueCurve }: Setup, speed: number) {
  const above = torqueCurve.findIndex((point) => point.speed >= speed)
  if (above === 0) return torqueCurve[0]!.torque
  if (above < 0) return torqueCurve.at(-1)!.torque
  const from = torqueCurve[above - 1]!
  const to = torqueCurve[above]!
  return from.torque + ((to.torque - from.torque) * (speed - from.speed)) / (to.speed - from.speed)
}

/** 1 bar in Pa: this much boost doubles the engine's torque. */
const BAR = 100_000

/** How many times the unboosted torque the engine gives with this boost, in Pa. */
export const boosted = (boost: number) => 1 + boost / BAR

/** The boost that full throttle settles at, in Pa, at an engine speed in rad/s. */
export type SteadyBoost = (speed: number) => number

/** The most torque the engine gives at full throttle at any engine speed, in N·m. */
export function peakTorque(setup: Setup, steadyBoost: SteadyBoost) {
  // The curve's points, and speeds between, as rising boost can move the peak off them.
  const speeds = setup.torqueCurve.map((point) => point.speed)
  for (let s = setup.idleSpeed; s < setup.engineSpeedLimit; s += fromRpm(10)) speeds.push(s)
  return (
    setup.displacement *
    Math.max(...speeds.map((s) => torquePerVolume(setup, s) * boosted(steadyBoost(s))))
  )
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
