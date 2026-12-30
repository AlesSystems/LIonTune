/**
 * What the frame loop tells the interface. The loop writes here every frame and
 * React reads it a few times a second, so React never runs per frame (ADR-0002).
 */
import type { Snapshot } from '../simulation/driveSession'
import { createFrameCheck, type FrameCheckStatus } from './frameCheck'

/** The canvas a frame check ran on. */
export interface Canvas {
  /** CSS pixels. */
  width: number
  height: number
  /** Pixels actually drawn. */
  drawnWidth: number
  drawnHeight: number
}

/** The frame rate is averaged over windows of at least this long, in ms. */
const RATE_WINDOW_MS = 500

export function createReadout(canvas: () => Canvas) {
  const check = createFrameCheck()
  let snapshot: Snapshot | undefined
  let windowStart: number | undefined
  let windowFrames = 0
  let rate: number | undefined
  let checked: Canvas | undefined

  return {
    /** Called by the frame loop with its timestamp in ms. Allocates nothing. */
    frame(time: number, current: Snapshot) {
      snapshot = current
      if (windowStart === undefined) windowStart = time
      else {
        windowFrames += 1
        if (time - windowStart >= RATE_WINDOW_MS) {
          rate = (windowFrames * 1000) / (time - windowStart)
          windowStart = time
          windowFrames = 0
        }
      }
      if (check.frame(time)) checked = canvas()
    },
    /** The tab was hidden: no frames are drawn, so measuring starts over. */
    hidden() {
      windowStart = rate = undefined
      windowFrames = 0
      check.cancel('the tab was hidden')
    },
    /** A result states one canvas size, so a change of size ends the check. */
    resized() {
      check.cancel('the window changed size')
    },
    startCheck: () => check.start(),
    cancelCheck: () => check.cancel('stopped by you'),
    snapshot: () => snapshot,
    /** Frames per second over the last window. */
    frameRate: () => rate,
    check: (): { status: FrameCheckStatus; canvas: Canvas | undefined } => ({
      status: check.status(),
      canvas: checked,
    }),
  }
}

export type Readout = ReturnType<typeof createReadout>
