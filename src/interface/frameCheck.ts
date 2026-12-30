/**
 * The one-minute frame check. Plain arithmetic on frame timestamps in ms, with
 * no browser features, so it can be tested on its own.
 */

/** The 60 FPS target: a frame takes no longer than this, in ms. */
export const FRAME_TARGET_MS = 16.7
/**
 * Allowance for timestamp jitter, in ms. A 60 Hz display delivers frames
 * 16.67 ms apart, give or take a fraction of a millisecond, so without it a
 * perfect run would fail. A missed refresh is far above the limit: 33 ms at
 * 60 Hz, 25 ms at 120 Hz after two missed, 20.8 ms at 144 Hz after two missed.
 */
export const JITTER_MS = 0.5
export const FRAME_LIMIT_MS = FRAME_TARGET_MS + JITTER_MS
/** Share of frames that must be within the limit, in percent. */
export const PASS_PERCENT = 99
export const CHECK_DURATION_MS = 60_000

export interface FrameResult {
  frames: number
  /** Frames within FRAME_LIMIT_MS. */
  onTime: number
  /** Rounded down, so a failed check never reads as 99%. */
  percent: number
  passed: boolean
  slowestMs: number
  durationMs: number
}

export type FrameCheckStatus =
  | { phase: 'idle' }
  | { phase: 'running'; elapsedMs: number }
  | { phase: 'cancelled'; reason: string }
  | { phase: 'done'; result: FrameResult }

export function createFrameCheck() {
  let phase: FrameCheckStatus['phase'] = 'idle'
  let last: number | undefined
  let elapsed = 0
  let frames = 0
  let onTime = 0
  let slowest = 0
  let reason = ''
  let result: FrameResult | undefined

  return {
    /** Starts afresh. Time is counted from the next frame. */
    start() {
      phase = 'running'
      last = result = undefined
      elapsed = frames = onTime = slowest = 0
    },
    /** Ends a running check without a result. */
    cancel(why: string) {
      if (phase !== 'running') return
      phase = 'cancelled'
      reason = why
    },
    /**
     * Takes a frame's timestamp. Allocates nothing until the check ends, and
     * returns true on the frame that ends it.
     */
    frame(time: number): boolean {
      if (phase !== 'running') return false
      if (last === undefined) {
        last = time
        return false
      }
      const interval = time - last
      last = time
      elapsed += interval
      frames += 1
      if (interval <= FRAME_LIMIT_MS) onTime += 1
      if (interval > slowest) slowest = interval
      // The margin keeps rounding in the sum from adding a frame.
      if (elapsed < CHECK_DURATION_MS - 1e-6) return false
      phase = 'done'
      result = {
        frames,
        onTime,
        percent: Math.floor((onTime * 10_000) / frames) / 100,
        passed: onTime * 100 >= frames * PASS_PERCENT,
        slowestMs: slowest,
        durationMs: elapsed,
      }
      return true
    },
    status(): FrameCheckStatus {
      if (phase === 'running') return { phase, elapsedMs: elapsed }
      if (phase === 'cancelled') return { phase, reason }
      if (phase === 'done') return { phase, result: result! }
      return { phase }
    },
  }
}
