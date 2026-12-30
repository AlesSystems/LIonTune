/**
 * Where the player is looking, away from a view's own direction. All views
 * share it.
 */
import type { Drag } from '../input/mouse'

/** Radians. `yaw` is positive to the right, `pitch` upwards. */
export interface Angles {
  yaw: number
  pitch: number
}

/** How far a view lets the player look, in radians. */
export interface LookLimits {
  /** To either side. Infinity goes all the way round. */
  yaw: number
  up: number
  down: number
}

const RADIANS_PER_PIXEL = 0.005
/** Seconds to take up about two thirds of the way back to the centre. */
const RECENTRE_LAG = 0.2

export function createLook() {
  const angles: Angles = { yaw: 0, pitch: 0 }
  const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

  return {
    /**
     * Turns the way the mouse is dragged: right looks right, up looks up. Once
     * the button is up, the view eases back to the centre.
     */
    update(drag: Drag, limits: LookLimits, elapsed: number): Readonly<Angles> {
      let yaw = angles.yaw + drag.x * RADIANS_PER_PIXEL
      let pitch = angles.pitch - drag.y * RADIANS_PER_PIXEL
      // Kept within half a turn, so that it comes back the shorter way.
      if (limits.yaw === Infinity) yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw))
      else yaw = clamp(yaw, -limits.yaw, limits.yaw)
      pitch = clamp(pitch, -limits.down, limits.up)
      const kept = drag.held ? 1 : Math.exp(-elapsed / RECENTRE_LAG)
      angles.yaw = yaw * kept
      angles.pitch = pitch * kept
      return angles
    },
  }
}
