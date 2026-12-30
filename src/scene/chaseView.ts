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
/** rad/s, so that a half turn is a swing and not a whip. */
const TURN_RATE = 3
/**
 * Above the first speed over the ground, in m/s, the camera looks the way the
 * Sedan is going, and below the second the way it points. The gap stops flicker.
 */
const TRAVEL_SPEED = 4
const NOSE_SPEED = 2
/** Metres of extra distance for each m/s the camera is behind the Sedan's speed. */
const STRETCH = 0.25
const MOST_STRETCH = 0.9

/**
 * The turn from one heading towards another over some seconds: at TURN_RATE
 * while far off, then closing by HEADING_LAG. Solved exactly, so that the same
 * time gives the same turn however it is cut into frames.
 */
function turnTowards(heading: number, toward: number, elapsed: number) {
  const off = Math.atan2(Math.sin(toward - heading), Math.cos(toward - heading))
  const capped = (Math.abs(off) - TURN_RATE * HEADING_LAG) / TURN_RATE
  const atCap = Math.max(0, Math.min(elapsed, capped))
  const left = (Math.abs(off) - TURN_RATE * atCap) * Math.exp(-(elapsed - atCap) / HEADING_LAG)
  return Math.sign(off) * (Math.abs(off) - left)
}

/**
 * Follows behind the Sedan, level however the body pitches and rolls.
 *
 * The camera is placed from the Sedan's own position, and only its heading and
 * distance trail. So at a steady speed it neither drifts back nor pulses with
 * uneven frames. It follows the way the Sedan is going, so in a slide the Sedan
 * turns within the view. At low speed and when backing up on purpose it follows
 * the nose, so reversing does not swing it round. Looking around orbits the
 * Sedan.
 */
export function createChaseView(camera: PerspectiveCamera): View {
  const nose = new Vector3()
  let heading = 0
  /** Signed as the speed is below, and trailing it. */
  let followedSpeed = 0
  let wasBacking = false
  let alongTravel = false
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
      const from = previous.groundVelocity
      const to = current.groundVelocity
      const vx = from.x + (to.x - from.x) * blend
      const vz = from.z + (to.z - from.z) * blend
      const overGround = Math.hypot(vx, vz)
      const backing = current.reverseEngaged
      // Negative while backing up, when the Sedan comes towards the camera.
      const speed = backing ? -overGround : overGround
      // At the start and after a Reset, when the steps count afresh, jump.
      const jump = current.step < lastStep
      lastStep = current.step

      if (jump || backing || overGround < NOSE_SPEED) alongTravel = false
      if (!backing && overGround > TRAVEL_SPEED) alongTravel = true
      // Standing on its nose or tail, the Sedan has no heading to take.
      const pointing = Math.hypot(nose.x, nose.z) > 0.2 ? Math.atan2(nose.x, nose.z) : heading
      const toward = alongTravel ? Math.atan2(vx, vz) : pointing

      if (jump) {
        heading = toward
        followedSpeed = speed
      } else {
        heading += turnTowards(heading, toward, elapsed)
        // Engaging or leaving reverse turns the speed's sign over at once. Keep
        // the gap between the two speeds, so that the camera does not move.
        if (backing !== wasBacking) followedSpeed += 2 * speed
        followedSpeed += (speed - followedSpeed) * (1 - Math.exp(-elapsed / SPEED_LAG))
      }

      wasBacking = backing

      // Falls back while the Sedan speeds up and closes in while it brakes, and
      // the other way round when it backs up, as the speed is negative then.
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
