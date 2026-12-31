/**
 * The turbo: a source of boost, in Pa above atmosphere. The engine only receives
 * the pressure, so another source, such as a supercharger, could take its place.
 */
import { STEP } from './physicsWorld'
import { fromRpm, type Setup } from './setup'

/** The engine speed for full boost without lag, and how much each second of lag adds. */
const FULL_BOOST_SPEED = fromRpm(2000)
const FULL_BOOST_SPEED_PER_LAG = fromRpm(2000)

export function createTurbo(setup: Setup) {
  let boostPressure = 0
  let fullSpeed = 0
  /** The share of the way to the target covered in one step: all of it without lag. */
  let approach = 1
  let boost = 0

  /** Takes other values. The boost already built stays. */
  function adjust({ boostPressure: pressure, turboLag }: Setup) {
    boostPressure = pressure
    fullSpeed = FULL_BOOST_SPEED + FULL_BOOST_SPEED_PER_LAG * turboLag
    approach = turboLag > 0 ? 1 - Math.exp(-STEP / turboLag) : 1
  }
  adjust(setup)

  /**
   * The boost that full throttle settles at, at an engine speed in rad/s: none up
   * to half the full-boost speed, then rising evenly to all of it.
   */
  const steady = (engineSpeed: number) =>
    boostPressure * Math.min(1, Math.max(0, (2 * engineSpeed) / fullSpeed - 1))

  /** Advances one step. pedal is 0 to 1, as the engine follows it. */
  function step(engineSpeed: number, pedal: number) {
    boost += (steady(engineSpeed) * pedal - boost) * approach
    return boost
  }

  return { steady, step, adjust, read: () => boost }
}
