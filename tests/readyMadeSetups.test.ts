import { describe, expect, test } from 'vitest'
import {
  createDriveSession,
  readyMadeSetups,
  STEP,
  stockSetup,
  testingGround,
  type DriveSession,
  type HeldControls,
  type Setup,
  type Snapshot,
} from '../src/simulation/driveSession'

const none: HeldControls = {
  accelerate: false,
  brake: false,
  steerLeft: false,
  steerRight: false,
  handbrake: false,
  reset: false,
  shiftUp: false,
  shiftDown: false,
  switchMode: false,
}
const accelerate: HeldControls = { ...none, accelerate: true }

const longGround = {
  ...testingGround,
  straight: { ...testingGround.straight, minZ: -1000, maxZ: 20_000 },
}

const open = (values: Setup = stockSetup) => createDriveSession(values, longGround)
const now = (session: DriveSession) => session.advance(0, none).current
const step = (session: DriveSession, held: HeldControls) => session.advance(STEP, held).current

function drive(session: DriveSession, held: HeldControls, seconds: number): Snapshot {
  let snapshot = now(session)
  for (let i = 0; i < Math.round(seconds / STEP); i++) snapshot = step(session, held)
  return snapshot
}

const named = (name: string) => readyMadeSetups.find((choice) => choice.name === name)!.setup

/** Both drives are the same now and for the next seconds of full throttle. */
function expectSameDrive(a: DriveSession, b: DriveSession) {
  expect(now(a)).toEqual(now(b))
  for (let i = 0; i < 6 / STEP; i++) expect(step(a, accelerate)).toEqual(step(b, accelerate))
}

describe('the Ready-made setups', () => {
  test('are the five of the spec, in order, and can’t be changed', () => {
    const turbo = { ...stockSetup, boostPressure: 100_000, turboLag: 0.5 }
    expect(readyMadeSetups.map((choice) => choice.name)).toEqual([
      'Stock',
      'Turbo RWD',
      'Turbo FWD',
      'Turbo AWD',
      'Turbo RWD, locked differential',
    ])
    expect(named('Stock')).toEqual(stockSetup)
    expect(named('Turbo RWD')).toEqual(turbo)
    expect(named('Turbo FWD')).toEqual({ ...turbo, drivetrain: 'FWD' })
    expect(named('Turbo AWD')).toEqual({ ...turbo, drivetrain: 'AWD' })
    expect(named('Turbo AWD').torqueSplit).toBe(0.4)
    expect(named('Turbo RWD, locked differential')).toEqual({ ...turbo, differentialLock: 1 })
    expect(Object.isFrozen(readyMadeSetups)).toBe(true)
    for (const choice of readyMadeSetups) {
      expect([Object.isFrozen(choice), Object.isFrozen(choice.setup)]).toEqual([true, true])
    }
  })
})

test('picking a setup Resets the Sedan and gives the drive of a fresh session', async () => {
  const used = await open()
  drive(used, accelerate, 5)
  used.changeSetup(named('Turbo RWD'))
  expect([now(used).time, now(used).forwardSpeed, now(used).boost]).toEqual([0, 0, 0])
  expectSameDrive(used, await open(named('Turbo RWD')))
  // And back to the original car.
  used.changeSetup(named('Stock'))
  expectSameDrive(used, await open())
})

test('time left over from before a pick does not move the new drive', async () => {
  const used = await open()
  used.advance(STEP * 1.9, accelerate)
  used.changeSetup(stockSetup)
  expect(used.advance(STEP * 0.5, none).current.step).toBe(0)
})

test('picking a setup keeps Manual, in 1st', async () => {
  const used = await open()
  step(used, { ...none, switchMode: true })
  drive(used, accelerate, 3)
  step(used, { ...accelerate, shiftUp: true })
  used.changeSetup(named('Turbo RWD'))
  expect([now(used).mode, now(used).gear]).toEqual(['manual', 1])
  const fresh = await open(named('Turbo RWD'))
  step(fresh, { ...none, switchMode: true })
  step(fresh, { ...none, reset: true })
  expectSameDrive(used, fresh)
})

test('a mode key pressed just before a pick is not lost', async () => {
  const session = await open()
  // Too short for a step, so the press still waits.
  session.advance(0, { ...none, switchMode: true })
  session.changeSetup(stockSetup)
  expect(now(session).mode).toBe('manual')
  expect(step(session, none).mode).toBe('manual')
})

test('changing the picked values afterwards does not change the drive', async () => {
  const values = { ...stockSetup, gearRatios: [...stockSetup.gearRatios] }
  const session = await open()
  session.changeSetup(values)
  values.gearRatios[0] = 1
  step(session, { ...none, reset: true })
  const fresh = await open()
  step(fresh, { ...none, reset: true })
  expectSameDrive(session, fresh)
})
