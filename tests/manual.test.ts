import { describe, expect, test } from 'vitest'
import {
  createDriveSession,
  STEP,
  stockSetup as setup,
  testingGround,
  type DriveSession,
  type HeldControls,
  type Setup,
  type Snapshot,
} from '../src/simulation/driveSession'
import { accelerate, named, none, now, record, step } from './driving'
import { rpm } from './handCalculations'

const longGround = {
  ...testingGround,
  straight: { ...testingGround.straight, minZ: -1000, maxZ: 20_000 },
}

const open = (values: Setup = setup) => createDriveSession(values, longGround)

const drive = (session: DriveSession, held: HeldControls, seconds: number) =>
  record(session, held, seconds).at(-1)!

/** One press of a key, over one step, with the other keys held as given. */
function press(
  session: DriveSession,
  key: 'shiftUp' | 'shiftDown' | 'switchMode',
  held: HeldControls = none,
) {
  step(session, held)
  return step(session, { ...held, [key]: true })
}

async function openManual(values: Setup = setup) {
  const session = await open(values)
  press(session, 'switchMode')
  return session
}

test('a drive starts in Automatic, and each press of the mode key switches', async () => {
  const session = await open()
  expect(now(session).mode).toBe('automatic')
  const key = { ...none, switchMode: true }
  expect(step(session, key).mode).toBe('manual')
  // Holding it does not switch again.
  expect(drive(session, key, 0.5).mode).toBe('manual')
  expect(press(session, 'switchMode').mode).toBe('automatic')
})

test('each press of a shift key moves one gear, between 1st and the top gear', async () => {
  const session = await openManual()
  const up = { ...none, shiftUp: true }
  expect(press(session, 'shiftUp').gear).toBe(2)
  // Holding it does not shift again.
  expect(drive(session, up, 1).gear).toBe(2)
  for (const gear of [3, 4, 5, 5]) {
    expect(press(session, 'shiftUp').gear).toBe(gear)
    drive(session, none, 0.5)
  }
  // A press that changes nothing starts no shift.
  expect(press(session, 'shiftUp').shifting).toBe(false)
  for (const gear of [4, 3, 2, 1, 1]) {
    expect(press(session, 'shiftDown').gear).toBe(gear)
    drive(session, none, 0.5)
  }
})

test('in Manual the gear stays until a key is pressed, at the engine speed limit too', async () => {
  const run = record(await openManual(), accelerate, 10).filter((s) => s.time > 6)
  for (const s of run) expect(s.gear).toBe(1)
  const speeds = run.map((s) => s.engineSpeed)
  expect(Math.max(...speeds)).toBeLessThan(setup.engineSpeedLimit * 1.02)
  expect(Math.min(...speeds)).toBeGreaterThan(setup.engineSpeedLimit - rpm(250))
  // The engine cuts and comes back.
  expect(run.some((s) => s.engineTorque < 0)).toBe(true)
  expect(run.some((s) => s.engineTorque > 100)).toBe(true)
})

test('in Automatic the shift keys do nothing', async () => {
  const pressing = await open()
  const left = await open()
  for (let i = 0; i < 12 / STEP; i++) {
    const tap = i % 30 === 0
    expect(step(pressing, { ...accelerate, shiftUp: tap })).toEqual(step(left, accelerate))
  }
  for (let i = 0; i < 6 / STEP; i++) {
    const tap = i % 30 === 0
    expect(step(pressing, { ...accelerate, shiftDown: tap })).toEqual(step(left, accelerate))
  }
})

test.each([0.3, 0.6])('a shift in Manual takes %f s with no drive', async (shiftTime) => {
  const session = await openManual({ ...setup, shiftTime })
  drive(session, accelerate, 3)
  const shift = [press(session, 'shiftUp', accelerate)]
  while (shift.at(-1)!.shifting) shift.push(step(session, accelerate))
  shift.pop()
  expect(shift.length).toBe(Math.round(shiftTime / STEP))
  for (const s of shift) expect([s.gear, s.engineTorque]).toEqual([2, 0])
})

test('a second press during a shift skips a gear and starts the shift time again', async () => {
  const session = await openManual()
  drive(session, accelerate, 3)
  press(session, 'shiftUp', accelerate)
  record(session, accelerate, 0.1)
  const shift = [press(session, 'shiftUp', accelerate)]
  expect(shift[0]!.gear).toBe(3)
  while (shift.at(-1)!.shifting) shift.push(step(session, accelerate))
  expect(shift.length - 1).toBe(Math.round(setup.shiftTime / STEP))
})

test('switching to Manual keeps the gear', async () => {
  const session = await open()
  const driving = drive(session, accelerate, 12)
  expect(driving.gear).toBeGreaterThan(1)
  const switched = press(session, 'switchMode', accelerate)
  expect([switched.gear, switched.shifting]).toEqual([driving.gear, false])
  expect(drive(session, none, 30).gear).toBe(driving.gear)
})

/** The engine speed a wheel turning at this speed would give the engine in a gear. */
const inGear = (spinSpeed: number, gear: number) =>
  spinSpeed * setup.gearRatios[gear - 1]! * setup.finalDrive

const fastestWheel = (s: Snapshot) => Math.max(...s.wheels.map((w) => w.spinSpeed))

/** Drives up through the gears to a speed in 3rd. */
async function inThird(speed: number, values: Setup = setup) {
  const session = await openManual(values)
  drive(session, accelerate, 2)
  press(session, 'shiftUp', accelerate)
  drive(session, accelerate, 4)
  press(session, 'shiftUp', accelerate)
  while (step(session, accelerate).forwardSpeed < speed);
  return session
}

test('a downshift that would over-rev the engine is refused', async () => {
  // 30 m/s is above 2nd's 24.4 m/s at the limit and below 3rd's 36.7 m/s.
  const fast = await inThird(30)
  const before = step(fast, none)
  expect(inGear(fastestWheel(before), 2)).toBeGreaterThan(setup.engineSpeedLimit)
  const refused = press(fast, 'shiftDown')
  expect([refused.gear, refused.shifting]).toEqual([3, false])

  const slow = await inThird(22)
  const taken = press(slow, 'shiftDown')
  expect(inGear(fastestWheel(taken), 2)).toBeLessThan(setup.engineSpeedLimit)
  expect(taken.gear).toBe(2)
})

test('locked rear wheels do not let an over-revving downshift through', async () => {
  const session = await inThird(30)
  const locked = drive(session, { ...none, handbrake: true }, 0.4)
  for (const wheel of locked.wheels.slice(2)) expect(wheel.spinSpeed).toBe(0)
  expect(inGear(fastestWheel(locked), 2)).toBeGreaterThan(setup.engineSpeedLimit)
  expect(press(session, 'shiftDown', { ...none, handbrake: true }).gear).toBe(3)
})

test('brakes locking every wheel do not let an over-revving downshift through', async () => {
  const session = await inThird(30, { ...setup, brakeTorque: 9000 })
  const locked = drive(session, { ...none, brake: true }, 0.5)
  for (const wheel of locked.wheels) expect(wheel.spinSpeed).toBeCloseTo(0, 3)
  expect(inGear(locked.forwardSpeed / setup.wheelRadius, 2)).toBeGreaterThan(setup.engineSpeedLimit)
  expect(press(session, 'shiftDown', { ...none, brake: true }).gear).toBe(3)
})

test('a spinning inside wheel does not refuse a downshift that would not over-rev', async () => {
  const turbo = named('Turbo RWD')
  const session = await openManual({ ...turbo, maxSteerAngle: (35 * Math.PI) / 180 })
  let s = now(session)
  while (s.forwardSpeed < 6) s = step(session, accelerate)
  press(session, 'shiftUp', accelerate)
  while (s.forwardSpeed < 10) s = step(session, accelerate)
  // Turning hard under power, until the inside wheel alone would over-rev 1st.
  while (inGear(fastestWheel(s), 1) <= setup.engineSpeedLimit) {
    s = step(session, { ...accelerate, steerLeft: true })
    expect(s.time).toBeLessThan(10)
  }
  expect(inGear((s.wheels[2]!.spinSpeed + s.wheels[3]!.spinSpeed) / 2, 1)).toBeLessThan(
    setup.engineSpeedLimit,
  )
  expect(press(session, 'shiftDown', { ...accelerate, steerLeft: true }).gear).toBe(1)
})

test('coming to a stop selects 1st, and 2nd can then be picked to pull away in', async () => {
  const session = await inThird(15)
  // Both pedals: brakes to a stop without going on into reverse.
  const stopping = record(session, { ...accelerate, brake: true }, 6)
  const stopped = stopping.at(-1)!
  expect(Math.abs(stopped.forwardSpeed)).toBeLessThan(0.1)
  expect(stopped.gear).toBe(1)
  // Through a normal shift.
  const changed = stopping.findIndex((s) => s.gear === 1)
  expect(stopping[changed - 1]!.gear).toBe(3)
  expect(stopping[changed]!.shifting).toBe(true)

  expect(press(session, 'shiftUp').gear).toBe(2)
  expect(drive(session, none, 1).gear).toBe(2)
  const away = drive(session, accelerate, 4)
  expect(away.gear).toBe(2)
  expect(away.forwardSpeed).toBeGreaterThan(5)
})

test('in Manual, S brakes and reverses from any gear, and W then drives off in 1st', async () => {
  const session = await inThird(15)
  const braking = record(session, { ...none, brake: true }, 6)
  // Straight from 3rd into reverse, with one shift.
  expect(new Set(braking.map((s) => s.gear))).toEqual(new Set([3, -1]))
  const reversing = braking.at(-1)!
  expect(reversing.forwardSpeed).toBeLessThan(-3)
  // The shift keys are ignored in reverse.
  expect(press(session, 'shiftUp', { ...none, brake: true }).gear).toBe(-1)
  expect(press(session, 'shiftDown').gear).toBe(-1)
  const forwards = drive(session, accelerate, 5)
  expect(forwards.gear).toBe(1)
  expect(forwards.forwardSpeed).toBeGreaterThan(5)
})

test('Reset keeps Manual, selects 1st and gives the drive of a fresh session', async () => {
  const used = await inThird(20)
  const restarted = step(used, { ...none, reset: true })
  expect([restarted.mode, restarted.gear, restarted.step]).toEqual(['manual', 1, 0])
  const fresh = await open()
  expect(step(used, none)).toEqual(step(fresh, { ...none, switchMode: true }))
  for (let i = 0; i < 5 / STEP; i++) {
    const held = { ...accelerate, shiftUp: i === 300 }
    expect(step(used, held)).toEqual(step(fresh, held))
  }
})

test('switching back to Automatic forgets the wheelspin it was waiting out', async () => {
  const field = {
    ...testingGround,
    straight: { minX: -500, maxX: 500, minZ: -500, maxZ: 500 },
  }
  const circle = { ...accelerate, steerLeft: true }
  // At full lock a spinning inside wheel makes it change up to 3rd and stay there.
  const circling = async () => {
    const session = await createDriveSession(setup, field)
    drive(session, circle, 12)
    return session
  }
  const kept = await circling()
  const toggled = await circling()
  press(toggled, 'switchMode', circle)
  press(toggled, 'switchMode', circle)
  expect(now(toggled).mode).toBe('automatic')
  expect(Math.min(...record(kept, circle, 2).map((s) => s.gear))).toBe(3)
  // At 7 m/s a fresh Automatic takes a lower gear.
  expect(Math.min(...record(toggled, circle, 2).map((s) => s.gear))).toBeLessThan(3)
})

describe('presses seen between steps', () => {
  /** A 144 Hz frame is shorter than a 120 Hz step, so some frames run none. */
  test.each(['shiftUp', 'switchMode', 'reset'] as const)(
    '%s pressed for a single frame with no step acts on the next step',
    async (key) => {
      const session = await openManual()
      drive(session, accelerate, 1)
      const before = now(session)
      expect(session.advance(1 / 144, { ...accelerate, [key]: true }).current.step).toBe(
        before.step,
      )
      const after = session.advance(1 / 144, accelerate).current
      if (key === 'shiftUp') expect(after.gear).toBe(2)
      if (key === 'switchMode') expect(after.mode).toBe('automatic')
      if (key === 'reset') expect(after.step).toBe(0)
    },
  )
})

describe('the same key presses give the same drive in Manual', () => {
  /** Keys change on sixths of a second, which all three frame rates share. */
  const keys = (sixth: number): HeldControls => {
    const base = sixth < 90 ? accelerate : sixth < 126 ? { ...none, brake: true } : accelerate
    return {
      ...base,
      switchMode: sixth === 0,
      shiftUp: [18, 36, 38, 140].includes(sixth),
      shiftDown: [60, 84, 86].includes(sixth),
    }
  }

  async function at(framesPerSecond: number) {
    const session = await open()
    const sixths: Snapshot[] = []
    let frame = session.advance(0, none)
    for (let i = 0; i < 150; i++) {
      for (let j = 0; j < framesPerSecond / 6; j++) {
        frame = session.advance(1 / framesPerSecond, keys(i))
      }
      sixths.push(frame.current)
    }
    return sixths
  }

  test('at 30, 60 and 144 frames per second and in two identical sessions', async () => {
    const slow = await at(30)
    expect(new Set(slow.map((s) => s.gear))).toEqual(new Set([-1, 1, 2, 3, 4]))
    expect(await at(30)).toEqual(slow)
    expect(await at(60)).toEqual(slow)
    expect(await at(144)).toEqual(slow)
  })
})
