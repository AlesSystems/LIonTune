import { MathUtils, Vector3, type PerspectiveCamera } from 'three'
import type { View } from './view'

/** The camera's place behind and above the Sedan's centre of gravity, in m. */
const DISTANCE = 6.2
const HEIGHT = 1.8
const AIM_HEIGHT = 0.4
const LOWEST = 0.3
const FIELD_OF_VIEW = 60
/** Seconds to take up about two thirds of a change of heading, and of speed. */
const HEADING_LAG = 0.18
const SPEED_LAG = 0.35
/** Metres of extra distance for each m/s the camera is behind the Sedan's speed. */
const STRETCH = 0.25
const MOST_STRETCH = 0.9

/**
 * Follows behind the Sedan, level however the body pitches and rolls.
 *
 * The camera is placed from the Sedan's own position, and only its heading and
 * distance trail. So at a steady speed it neither drifts back nor pulses with
 * uneven frames. It follows the nose, so reversing does not swing it round.
 * Looking around orbits the Sedan.
 */
export function createChaseView(camera: PerspectiveCamera): View {
  const nose = new Vector3()
  let heading = 0
  let followedSpeed = 0
  let lastStep = Infinity

  return {
    lookLimits: {
      yaw: Infinity,
      // Up takes the camera down to about wheel height, and down nearly overhead.
      up: MathUtils.degToRad(17),
      down: MathUtils.degToRad(65),
    },
    enter() {
      // The heading and speed it trailed are stale, so jump.
      lastStep = Infinity
      camera.fov = FIELD_OF_VIEW
      camera.updateProjectionMatrix()
    },
    update(car, { previous, current, blend }, elapsed, look) {
      nose.set(0, 0, 1).applyQuaternion(car.quaternion)
      // Standing on its nose or tail, the Sedan has no heading to take.
      const toward = Math.hypot(nose.x, nose.z) > 0.2 ? Math.atan2(nose.x, nose.z) : heading
      const speed =
        previous.forwardSpeed + (current.forwardSpeed - previous.forwardSpeed) * blend

      // At the start and after a Reset, when the steps count afresh, jump.
      if (current.step < lastStep) {
        heading = toward
        followedSpeed = speed
      } else {
        const turn = Math.atan2(Math.sin(toward - heading), Math.cos(toward - heading))
        heading += turn * (1 - Math.exp(-elapsed / HEADING_LAG))
        followedSpeed += (speed - followedSpeed) * (1 - Math.exp(-elapsed / SPEED_LAG))
      }
      lastStep = current.step

      // Falls back while the Sedan speeds up and closes in while it brakes,
      // measured along the nose, so the same holds in reverse.
      const behind = (speed - followedSpeed) * STRETCH
      const distance = DISTANCE + Math.max(-MOST_STRETCH, Math.min(MOST_STRETCH, behind))
      // On a sphere round the point aimed at. Looking right turns the camera's
      // own heading right, and looking up lowers it.
      const { x, y, z } = car.position
      const radius = Math.hypot(distance, HEIGHT - AIM_HEIGHT)
      const elevation = Math.atan2(HEIGHT - AIM_HEIGHT, distance) - look.pitch
      const facing = heading - look.yaw
      const across = radius * Math.cos(elevation)
      camera.position.set(
        x - Math.sin(facing) * across,
        Math.max(LOWEST, y + AIM_HEIGHT + radius * Math.sin(elevation)),
        z - Math.cos(facing) * across,
      )
      camera.lookAt(x, y + AIM_HEIGHT, z)
    },
  }
}
