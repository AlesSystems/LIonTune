/** Formulas that the tests hold the simulation against, kept apart from its code. */
import { STEP, type Setup, type Snapshot } from '../src/simulation/driveSession'

export const G = 9.80665
export const AIR_DENSITY = 1.225

/** rad/s */
export const rpm = (value: number) => (value * Math.PI) / 30

/** Aerodynamic drag plus rolling resistance on flat ground, in N. */
export const resistance = (values: Setup, speed: number) =>
  0.5 * AIR_DENSITY * values.dragArea * speed ** 2 + values.rollingResistance * values.mass * G

/**
 * Full-throttle torque in N·m at an engine speed, from the setup's curve: level
 * below its first point, and past its last carrying on along the last section
 * down to zero.
 */
export function fullTorque({ torqueCurve, displacement }: Setup, speed: number) {
  let torque = torqueCurve[0]!.torque
  for (let i = 1; i < torqueCurve.length; i++) {
    const [from, to] = [torqueCurve[i - 1]!, torqueCurve[i]!]
    if (speed <= from.speed) break
    const along = (speed - from.speed) / (to.speed - from.speed)
    const last = i === torqueCurve.length - 1
    torque = from.torque + (last ? along : Math.min(1, along)) * (to.torque - from.torque)
  }
  return Math.max(0, torque) * displacement
}

/**
 * The drive torque on a wheel over one step in a straight line, in N·m: what its
 * tyre pushes with, from the Pacejka curve below Peak grip, plus what spins the
 * wheel up.
 *
 * A step solves each tyre's slip for the end of the step as if all four wheels
 * pushed like it, so the slip behind its force is not quite the snapshot's, which
 * is measured against the speed the body really reached.
 */
export function wheelTorque(values: Setup, before: Snapshot, after: Snapshot, i: number) {
  const wheel = after.wheels[i]!
  const reference = Math.max(1, Math.abs(after.forwardSpeed))
  const stiffness = Math.tan(Math.PI / (2 * values.tyreShape))
  const gained = after.forwardSpeed - before.forwardSpeed
  let force = 0
  for (let j = 0; j < 20; j++) {
    const slipSpeed = wheel.slip * reference + gained - (4 * STEP * force) / values.mass
    const sigma = slipSpeed / reference / values.peakSlipRatio
    force =
      values.peakGrip * wheel.load * Math.sin(values.tyreShape * Math.atan(stiffness * sigma))
  }
  const spinUp = (wheel.spinSpeed - before.wheels[i]!.spinSpeed) / STEP
  return force * values.wheelRadius + values.wheelInertia * spinUp
}
