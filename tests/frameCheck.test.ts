import { expect, test } from 'vitest'
import { createFrameCheck, type FrameResult } from '../src/interface/frameCheck'

/** Runs a check over frames of the given lengths, in ms, until it ends. */
function run(interval: (frame: number) => number): FrameResult {
  const check = createFrameCheck()
  check.start()
  let time = 1234.5
  check.frame(time)
  for (let i = 0; !check.frame((time += interval(i))); i++);
  const status = check.status()
  if (status.phase !== 'done') throw new Error(status.phase)
  return status.result
}

/** Half a millisecond early and late in turn, less a little. */
const jitter = (i: number) => (i % 2 === 0 ? 0.4 : -0.4)

test('passes a perfect 60 Hz run with timestamp jitter', () => {
  const result = run((i) => 1000 / 60 + jitter(i))

  expect(result.passed).toBe(true)
  expect(result.percent).toBe(100)
  expect(result.frames).toBeGreaterThanOrEqual(3600)
  expect(result.frames).toBeLessThanOrEqual(3601)
})

test('passes a 120 Hz run, also when every frame takes two refreshes', () => {
  expect(run((i) => 1000 / 120 + jitter(i)).percent).toBe(100)
  expect(run(() => 2000 / 120).percent).toBe(100)
})

test('fails a run at 30 frames per second', () => {
  const result = run(() => 1000 / 30)

  expect(result).toMatchObject({ passed: false, percent: 0, frames: 1800 })
})

test('passes at 99% of frames on time and fails below it', () => {
  // 4000 frames that take 60 s together, some of them late.
  const exact = (late: number) =>
    run((i) => (i < late ? 20 : (60_000 - late * 20) / (4000 - late)))
  expect(exact(40)).toMatchObject({ frames: 4000, percent: 99, passed: true })
  expect(exact(44)).toMatchObject({ frames: 4000, percent: 98.9, passed: false })
  expect(exact(41)).toMatchObject({ percent: 98.97, passed: false })
})

test('counts one long gap once, and as the slowest frame', () => {
  const result = run((i) => (i === 100 ? 500 : 1000 / 60))

  expect(result.frames - result.onTime).toBe(1)
  expect(result.slowestMs).toBeCloseTo(500, 6)
  expect(result.durationMs).toBeGreaterThanOrEqual(60_000 - 1e-6)
})

test('gives no result once cancelled, and starts afresh after', () => {
  const check = createFrameCheck()
  check.cancel('not running')
  expect(check.status()).toEqual({ phase: 'idle' })

  check.start()
  check.frame(0)
  check.frame(100)
  check.cancel('the tab was hidden')
  expect(check.frame(70_000)).toBe(false)
  expect(check.status()).toEqual({ phase: 'cancelled', reason: 'the tab was hidden' })

  check.start()
  expect(check.frame(80_000)).toBe(false)
  expect(check.status()).toEqual({ phase: 'running', elapsedMs: 0 })
})
