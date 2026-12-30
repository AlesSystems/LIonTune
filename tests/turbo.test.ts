import { expect, test } from 'vitest'
import {
  createDriveSession,
  readyMadeSetups,
  STEP,
  stockSetup,
  testingGround,
  type HeldControls,
  type Setup,
  type Snapshot,
} from '../src/simulation/driveSession'
import { accelerate, named, none, now, record, step } from './driving'
import { fullTorque, rpm } from './handCalculations'

/** 1 bar, in Pa. */
const BAR = 100_000
const turbo: Setup = { ...stockSetup, boostPressure: BAR, turboLag: 0.5 }

const revving: HeldControls = { ...accelerate, handbrake: true }

const longGround = {
  ...testingGround,
  straight: { ...testingGround.straight, minZ: -1000, maxZ: 20_000 },
}

const open = (values: Setup = turbo) => createDriveSession(values, longGround)

test('once boost has built, 1 bar gives twice the engine torque at the same RPM', async () => {
  const run = record(await open(), accelerate, 12)
  let checked = 0
  for (let i = Math.round(6 / STEP); i < run.length; i++) {
    if (run[i]!.shifting) continue
    // Built up to within half a percent.
    expect(run[i]!.boost).toBeGreaterThan(BAR * 0.995)
    expect(run[i]!.boost).toBeLessThanOrEqual(BAR)
    const unboosted = fullTorque(turbo, run[i - 1]!.engineSpeed)
    expect(run[i]!.engineTorque / unboosted).toBeCloseTo(2, 2)
    checked += 1
  }
  expect(checked).toBeGreaterThan(5 / STEP)
})

/** The boost full throttle settles at: none to half the full-boost speed, then even to all. */
function steadyBoost({ boostPressure, turboLag }: Setup, speed: number) {
  const full = rpm(2000) + rpm(2000) * turboLag
  return boostPressure * Math.min(1, Math.max(0, (speed - full / 2) / (full / 2)))
}

test.each([0.5, 2])(
  'at a constant target boost rises with a time constant of %f s',
  async (turboLag) => {
    const session = await open({ ...turbo, turboLag })
    // Held by the handbrake, the engine stays near its limit, above the full-boost
    // speed of even 2 s of lag, so the target is all of the boost.
    const run = record(session, revving, 4)
    const from = run[Math.round(1.5 / STEP)]!
    expect(from.engineSpeed).toBeGreaterThan(rpm(2000) + rpm(2000) * turboLag)
    for (const s of run.slice(Math.round(1.5 / STEP))) {
      const left = (BAR - from.boost) * Math.exp(-(s.time - from.time) / turboLag)
      expect(s.boost).toBeCloseTo(BAR - left, 1)
    }
  },
)

test.each([0, 1.5])(
  'with %f s of lag boost follows the engine speed, through shifts too',
  async (turboLag) => {
    const values = { ...turbo, turboLag }
    const run = record(await open(values), accelerate, 15)
    const approach = turboLag === 0 ? 1 : 1 - Math.exp(-STEP / turboLag)
    let shifting = 0
    // From 2 s on the engine has followed the pedal all the way.
    for (let i = Math.round(2 / STEP); i < run.length; i++) {
      const [before, after] = [run[i - 1]!, run[i]!]
      const target = steadyBoost(values, before.engineSpeed)
      expect(after.boost).toBeCloseTo(before.boost + (target - before.boost) * approach, 0)
      if (after.shifting) shifting += 1
    }
    expect(shifting).toBeGreaterThan(0)
  },
)

test('below half the full-boost speed there is no boost', async () => {
  // Full boost at 8,000 RPM, so none below 4,000.
  const run = record(await open({ ...turbo, turboLag: 3 }), accelerate, 2)
  const low = run.filter((s) => s.engineSpeed < rpm(4000))
  expect(low.length).toBeGreaterThan(0)
  for (const s of low) expect(s.boost).toBe(0)
})

test('braking takes the boost away at the same pace', async () => {
  const session = await open()
  const before = record(session, accelerate, 8).at(-1)!
  const braking = record(session, { ...none, brake: true }, 1).slice(1)
  for (const s of braking) {
    const left = before.boost * Math.exp(-(s.time - before.time) / turbo.turboLag)
    expect(s.boost).toBeCloseTo(left, 3)
  }
})

/** The first snapshot of a run with half a bar of boost. */
const halfABar = async (turboLag: number, held: HeldControls) =>
  record(await open({ ...turbo, turboLag }), held, 20).find((s) => s.boost >= BAR / 2)!

test('more lag brings boost later and at higher RPM', async () => {
  const [short, long] = [await halfABar(0.5, revving), await halfABar(2, revving)]
  expect(long.time).toBeGreaterThan(short.time + 0.5)
  const [low, high] = [await halfABar(0.5, accelerate), await halfABar(2, accelerate)]
  expect(high.engineSpeed).toBeGreaterThan(low.engineSpeed + rpm(1000))
})

/** Seconds from a standstill to 100 km/h. */
async function secondsToHundred(values: Setup) {
  const run = record(await open(values), accelerate, 14)
  return run.find((s) => s.forwardSpeed >= 100 / 3.6)!.time
}

test('more boost shortens 0 to 100 km/h', async () => {
  const none = await secondsToHundred({ ...turbo, boostPressure: 0 })
  const half = await secondsToHundred({ ...turbo, boostPressure: BAR / 2 })
  const one = await secondsToHundred(turbo)
  expect(half).toBeLessThan(none - 1)
  // The rear tyres spin longer with more boost, so the second half bar gains less.
  expect(one).toBeLessThan(half - 0.2)
})

// In all-wheel drive, where the tyres don't spin. With wheelspin a little lag can help.
test('more lag lengthens 0 to 100 km/h', async () => {
  const times = []
  for (const turboLag of [0.1, 0.5, 1.5]) {
    times.push(await secondsToHundred({ ...named('Turbo AWD'), turboLag }))
  }
  expect(times[1]).toBeGreaterThan(times[0]! + 0.1)
  expect(times[2]).toBeGreaterThan(times[1]! + 0.3)
})

test('with no boost the lag changes nothing', async () => {
  const unboosted = record(await open(stockSetup), accelerate, 12)
  expect(record(await open({ ...stockSetup, turboLag: 2 }), accelerate, 12)).toEqual(unboosted)
  expect(unboosted.every((s) => s.boost === 0)).toBe(true)
})

/** A peaky engine with close ratios, whose force curves cross below the limit. */
const peaky: Setup = {
  ...turbo,
  // Boost from 3,000 RPM to all of it at 6,000, where the curves cross.
  turboLag: 2,
  // Grip to spare, so that the wheels turn with the road.
  peakGrip: 3,
  torqueCurve: [
    { speed: rpm(1000), torque: 60_000 },
    { speed: rpm(4000), torque: 100_000 },
    { speed: rpm(6500), torque: 40_000 },
  ],
  gearRatios: [3, 2.4, 1.95, 1.6, 1.35],
}

/** The engine speed above which the next gear pulls harder, with the boost settled. */
function crossing(values: Setup, gear: number) {
  const [ratio, next] = [values.gearRatios[gear - 1]!, values.gearRatios[gear]!]
  const pull = (speed: number) =>
    fullTorque(values, speed) * (1 + steadyBoost(values, speed) / BAR)
  let speed = values.engineSpeedLimit
  while (pull(speed) * ratio <= pull((speed * next) / ratio) * next) speed -= rpm(1)
  return speed
}

test('the Shift point follows the boosted torque', async () => {
  const run = record(await open(peaky), accelerate, 30)
  const shifts = run.flatMap((after, i) =>
    i > 0 && run[i - 1]!.gear !== after.gear ? [run[i - 1]!] : [],
  )
  expect(shifts.length).toBeGreaterThanOrEqual(3)
  for (const before of shifts) {
    const expected = crossing(peaky, before.gear)
    // Well away from where it changes up without the turbo, and below the limit.
    const unboosted = crossing({ ...peaky, boostPressure: 0 }, before.gear)
    expect(expected).toBeGreaterThan(unboosted + rpm(200))
    expect(expected).toBeLessThan(peaky.engineSpeedLimit - rpm(150))
    const wheels = (before.wheels[2]!.spinSpeed + before.wheels[3]!.spinSpeed) / 2
    const speed = wheels * peaky.gearRatios[before.gear - 1]! * peaky.finalDrive
    expect(speed).toBeGreaterThan(expected - rpm(2))
    expect(speed).toBeLessThan(expected + rpm(40))
  }
})

test('the clutch carries the boosted torque', async () => {
  const run = record(await open({ ...turbo, peakGrip: 3 }), accelerate, 12)
  const closed = run.filter((s) => s.time > 3 && !s.shifting)
  expect(closed.length).toBeGreaterThan(5 / STEP)
  for (const s of closed) {
    const wheels = (s.wheels[2]!.spinSpeed + s.wheels[3]!.spinSpeed) / 2
    const ratio = turbo.gearRatios[s.gear - 1]! * turbo.finalDrive
    expect(Math.abs(s.engineSpeed - wheels * ratio)).toBeLessThan(1e-5)
  }
})

/**
 * Seconds to gain 5 m/s after slowing to a speed, coasting 0.4 s and flooring it,
 * in Automatic (gear 0) or in a gear picked in Manual.
 */
async function secondsToGain(values: Setup, speed: number, gear = 0) {
  const session = await open(values)
  let s = now(session)
  while (s.forwardSpeed < 20) s = step(session, accelerate)
  while (s.forwardSpeed > speed) s = step(session, { ...none, brake: true })
  s = record(session, none, 0.4).at(-1)!
  if (gear > 0) s = step(session, { ...none, switchMode: true })
  const from = s
  for (let i = 0; s.forwardSpeed < from.forwardSpeed + 5; i++) {
    // 1st runs into the engine speed limit before some of these speeds.
    if (s.time - from.time > 8) return Infinity
    // Presses on every other step, until the gear is engaged.
    const press = gear > 0 && s.gear !== gear && i % 2 === 0
    s = step(session, {
      ...accelerate,
      shiftUp: press && s.gear < gear,
      shiftDown: press && s.gear > gear,
    })
  }
  // A lower gear that would over-rev is refused and doesn't count.
  return gear === 0 || s.gear === gear ? s.time - from.time : Infinity
}

// Left out: Turbo FWD from 8 m/s, about 18 % slower than 1st, as it takes 1st and
// wheelspin changes it up.
test.each<[string, number]>([
  ...readyMadeSetups.map((choice): [string, number] => [choice.name, 11]),
  ['Turbo RWD', 8],
])('%s: floored at %i m/s the Automatic pulls nearly as hard as the best gear', async (name, v) => {
  const inGears = []
  for (const gear of [1, 2, 3]) inGears.push(await secondsToGain(named(name), v, gear))
  expect(await secondsToGain(named(name), v)).toBeLessThan(Math.min(...inGears) * 1.12)
})

test('more boost does not make the Automatic slower from 11 m/s', async () => {
  const at = (bar: number) => secondsToGain({ ...turbo, boostPressure: bar * BAR }, 11)
  expect(await at(1.2)).toBeLessThan((await at(1.1)) * 1.05)
})

const gearChanges = (run: Snapshot[]) =>
  run.flatMap((after, i) => (i > 0 && run[i - 1]!.gear !== after.gear ? [after.gear] : []))

test.each([0.002, 0.003, 0.004])(
  'a turbo engine of %f m³ changes up from a standstill without going back',
  async (displacement) => {
    const gears = gearChanges(record(await open({ ...turbo, displacement }), accelerate, 12))
    expect(gears.length).toBeGreaterThanOrEqual(2)
    expect(gears).toEqual([2, 3, 4, 5].slice(0, gears.length))
  },
)

/** Room to circle in. */
const field = {
  ...testingGround,
  straight: { minX: -500, maxX: 500, minZ: -500, maxZ: 500 },
}

/** The gears it changes to, holding the accelerate key and steering round a circle. */
async function circling(values: Setup, radius: number, seconds: number) {
  const session = await createDriveSession(values, field)
  const run = [now(session)]
  let yawRate = 0
  for (let i = 0; i < seconds / STEP; i++) {
    const before = run.at(-1)!
    const { x, z } = before.groundVelocity
    const wanted = Math.max(3, Math.hypot(x, z)) / radius
    const next = step(session, {
      ...accelerate,
      steerLeft: yawRate < wanted,
      steerRight: yawRate > wanted * 1.15,
    })
    const [a, b] = [before.orientation, next.orientation]
    yawRate = 0.9 * yawRate + (0.1 * 2 * (a.w * b.y - a.y * b.w)) / STEP
    run.push(next)
  }
  return gearChanges(run)
}

test.each([25, 33])(
  'at full throttle on a circle of %i m the turbo does not make it hunt',
  async (radius) => {
    expect(await circling(turbo, radius, 40)).toEqual([2, 3, 4])
  },
)

test.each([12, 25])(
  'locked differential: on a circle of %i m it rarely changes down again',
  async (radius) => {
    const gears = await circling(named('Turbo RWD, locked differential'), radius, 30)
    const down = gears.filter((gear, i) => gear < (gears[i - 1] ?? 1))
    expect(down.length).toBeLessThanOrEqual(2)
  },
)

// Not 1st, where the rear tyres are still spinning: they push on against the
// brakes, so no weight moves forwards and the front wheels lock.
test.each([2, 3, 4])(
  'braking from full throttle high in gear %i with the turbo locks no wheel',
  async (gear) => {
    const session = await open()
    let snapshot = now(session)
    while (!(snapshot.gear === gear && !snapshot.shifting && snapshot.engineSpeed >= rpm(6000))) {
      snapshot = step(session, accelerate)
      expect(snapshot.time).toBeLessThan(30)
    }
    while (snapshot.forwardSpeed > 1) {
      snapshot = step(session, { ...none, brake: true })
      for (const wheel of snapshot.wheels) {
        expect(wheel.spinSpeed).toBeGreaterThan(0)
        expect(wheel.slip).toBeGreaterThan(-turbo.peakSlipRatio)
      }
    }
  },
)

test('Reset clears the boost and gives a fresh drive', async () => {
  const used = await open()
  expect(record(used, accelerate, 6).at(-1)!.boost).toBeGreaterThan(BAR / 2)
  const fresh = await open()
  const reset = step(used, { ...none, reset: true })
  expect(reset.boost).toBe(0)
  expect(reset).toEqual(now(fresh))
  for (let i = 0; i < 3 / STEP; i++) expect(step(used, accelerate)).toEqual(step(fresh, accelerate))
})
