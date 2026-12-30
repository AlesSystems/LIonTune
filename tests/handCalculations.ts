/** Formulas that the tests hold the simulation against, kept apart from its code. */
import type { Setup } from '../src/simulation/driveSession'

export const G = 9.80665
export const AIR_DENSITY = 1.225

/** rad/s */
export const rpm = (value: number) => (value * Math.PI) / 30

/** Aerodynamic drag plus rolling resistance on flat ground, in N. */
export const resistance = (values: Setup, speed: number) =>
  0.5 * AIR_DENSITY * values.dragArea * speed ** 2 + values.rollingResistance * values.mass * G

/** Full-throttle torque in N·m at an engine speed, from the setup's curve. */
export function fullTorque({ torqueCurve, displacement }: Setup, speed: number) {
  let torque = torqueCurve[0]!.torque
  for (let i = 1; i < torqueCurve.length; i++) {
    const [from, to] = [torqueCurve[i - 1]!, torqueCurve[i]!]
    if (speed <= from.speed) break
    const along = Math.min(1, (speed - from.speed) / (to.speed - from.speed))
    torque = from.torque + along * (to.torque - from.torque)
  }
  return torque * displacement
}
