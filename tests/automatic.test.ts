import { expect, test } from 'vitest'
import {
  createDriveSession,
  STEP,
  stockSetup,
  testingGround,
  type HeldControls,
  type Setup,
  type Snapshot,
} from '../src/simulation/driveSession'
import { accelerate, gearChanges, named, none, now, step } from './driving'

const turbo = named('Turbo RWD')

/** Room to circle in. */
const field = {
  ...testingGround,
  straight: { minX: -500, maxX: 500, minZ: -500, maxZ: 500 },
}

const groundSpeed = ({ groundVelocity: { x, z } }: Snapshot) => Math.hypot(x, z)

/**
 * Every snapshot of steering round a circle, holding the accelerate key except
 * while it is lifted.
 */
async function circling(
  values: Setup,
  radius: number,
  seconds: number,
  lifted: (time: number) => boolean = () => false,
) {
  const session = await createDriveSession(values, field)
  const run = [now(session)]
  let yawRate = 0
  for (let i = 0; i < seconds / STEP; i++) {
    const before = run.at(-1)!
    const wanted = Math.max(3, groundSpeed(before)) / radius
    const next = step(session, {
      ...(lifted(before.time) ? none : accelerate),
      steerLeft: yawRate < wanted,
      steerRight: yawRate > wanted * 1.15,
    })
    const [a, b] = [before.orientation, next.orientation]
    yawRate = 0.9 * yawRate + (0.1 * 2 * (a.w * b.y - a.y * b.w)) / STEP
    run.push(next)
  }
  return run
}

test.each([25, 33])(
  'at full throttle on a circle of %i m the turbo does not make it hunt',
  async (radius) => {
    expect(gearChanges(await circling(turbo, radius, 40))).toEqual([2, 3, 4])
  },
)

test.each<[string, number, Setup]>([
  ['Stock', 12, stockSetup],
  ['Stock', 16, stockSetup],
  ['Turbo RWD', 12, turbo],
  ['Turbo RWD', 16, turbo],
])(
  '%s on a circle of %i m: W pressed again while rolling stays clear of the limiter',
  async (_, radius, values) => {
    const run = await circling(values, radius, 30, (time) => time >= 3 && time < 3.7)
    const driving = run.filter((s) => s.time > 5 && !s.shifting)
    expect(driving.filter((s) => s.engineTorque <= 0).length * STEP).toBe(0)
    const late = run.filter((s) => s.time > 10)
    const down = late.filter((s, i) => i > 0 && s.gear < late[i - 1]!.gear)
    expect(down.map((s) => s.time)).toEqual([])
  },
)

/**
 * Under this speed, in m/s, the Sedan has spun: cornering with grip on these circles
 * is at 8 to 13 m/s, and it spins round from 12 to 15 m/s.
 */
const SPUN_ROUND = 8

// At full throttle the locked rear wheels spin it round every few seconds, and it
// ends up rolling backwards, where 1st is right to pull away in.
test.each([12, 25])(
  'locked differential: on a circle of %i m it changes down only after a spin',
  async (radius) => {
    const run = await circling(named('Turbo RWD, locked differential'), radius, 30)
    /** The lowest speed since the last change up. */
    let slowest = Infinity
    let downs = 0
    for (let i = 1; i < run.length; i++) {
      const [before, after] = [run[i - 1]!, run[i]!]
      slowest = Math.min(slowest, groundSpeed(after))
      if (after.gear > before.gear) slowest = Infinity
      if (after.gear < before.gear) {
        expect(slowest).toBeLessThan(SPUN_ROUND)
        downs += 1
      }
    }
    // It did spin, so there was something to check.
    expect(downs).toBeGreaterThan(0)
  },
)

/**
 * Seconds to gain 5 m/s with the accelerate key held, in Automatic (gear 0) or in
 * a gear picked in Manual, after the drive that leads up to it.
 */
async function secondsToGain(values: Setup, leadUp: Drive, gear: number) {
  const session = await createDriveSession(values, field)
  let s = leadUp(now(session), (held) => step(session, held))
  const from = s
  if (gear > 0) s = step(session, { ...accelerate, switchMode: true })
  for (let i = 0; groundSpeed(s) < groundSpeed(from) + 5; i++) {
    // 1st runs into the engine speed limit before some of these speeds.
    if (s.time - from.time > 8) return Infinity
    // Presses on every other step, until the gear is engaged.
    const press = gear > 0 && s.gear !== gear && i < 20 && i % 2 === 0
    s = step(session, {
      ...accelerate,
      shiftUp: press && s.gear < gear,
      shiftDown: press && s.gear > gear,
    })
  }
  // A lower gear that would over-rev is refused and doesn't count.
  return gear === 0 || s.gear === gear ? s.time - from.time : Infinity
}

type Drive = (from: Snapshot, drive: (held: HeldControls) => Snapshot) => Snapshot

function hold(drive: (held: HeldControls) => Snapshot, held: HeldControls, seconds: number) {
  let s = drive(held)
  for (let i = 1; i < Math.round(seconds / STEP); i++) s = drive(held)
  return s
}

const turning = { ...accelerate, steerLeft: true }

/** A turn at full lock from 7 m/s, then straight with the keys given. */
const fromSeven =
  (seconds: number, after: HeldControls, forSeconds: number): Drive =>
  (from, drive) => {
    let s = from
    while (s.forwardSpeed < 7) s = drive(accelerate)
    hold(drive, turning, seconds)
    return hold(drive, after, forSeconds)
  }

test.each<[string, string, Drive]>([
  ['Turbo FWD', '10 s at full lock', (_, drive) => hold(drive, turning, 10)],
  ['Turbo RWD', 'a 3 s turn', fromSeven(3, accelerate, 0.2)],
  ['Turbo RWD', 'a 1.5 s turn and lifting for 0.5 s', fromSeven(1.5, none, 0.5)],
])('%s: after %s it pulls away nearly as fast as the best gear', async (name, _, leadUp) => {
  const inGears = []
  for (const gear of [1, 2, 3]) inGears.push(await secondsToGain(named(name), leadUp, gear))
  const automatic = await secondsToGain(named(name), leadUp, 0)
  expect(automatic).toBeLessThan(Math.min(...inGears) * 1.5)
})
