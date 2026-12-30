import { expect, test } from 'vitest'
import { createGarage } from '../src/garage/garage'
import {
  createDriveSession,
  STEP,
  testingGround,
  type ControlId,
  type DriveSession,
  type HeldControls,
  type Snapshot,
} from '../src/simulation/driveSession'
import { accelerate, gearChanges, none, now, record, step } from './driving'
import { rpm } from './handCalculations'

const longGround = {
  ...testingGround,
  straight: { ...testingGround.straight, minZ: -1000, maxZ: 20_000 },
}

type Changes = Partial<Record<ControlId, number>>

/** A drive with the Garage connected to it, as in the app. */
async function open(changes: Changes = {}) {
  const garage = createGarage()
  set(garage, changes)
  const session = await createDriveSession(garage.setup(), longGround)
  garage.connect(session)
  return { garage, session }
}

function set(garage: ReturnType<typeof createGarage>, changes: Changes) {
  for (const [id, shown] of Object.entries(changes)) garage.set(id as ControlId, shown)
}

const driveUntil = (
  session: DriveSession,
  held: HeldControls,
  done: (snapshot: Snapshot) => boolean,
) => {
  for (let i = 0; i < 60 / STEP; i++) {
    const snapshot = step(session, held)
    if (done(snapshot)) return snapshot
  }
  throw new Error('the Sedan never got there')
}

/** How far the engine speed ever moves in one step, in rad/s. */
const largestJump = (run: Snapshot[]) =>
  Math.max(...run.slice(1).map((s, i) => Math.abs(s.engineSpeed - run[i]!.engineSpeed)))

test('an adjustment takes effect at the next step, and the last one before it wins', async () => {
  const { garage, session } = await open()
  record(session, accelerate, 2)
  set(garage, { engineSpeedLimit: 9000 })
  set(garage, { engineSpeedLimit: 8000 })
  expect(now(session).engineSpeedLimit).toBe(rpm(6500))
  expect(step(session, accelerate).engineSpeedLimit).toBe(rpm(8000))
})

test('an adjustment keeps the Sedan’s motion, gear, boost and clock', async () => {
  const [adjusted, left] = [await open({ boostPressure: 1 }), await open({ boostPressure: 1 })]
  for (const { session } of [adjusted, left]) record(session, accelerate, 8)
  set(adjusted.garage, { displacement: 3, turboLag: 1.5, throttleResponse: 0.4 })
  const [before, twin] = [now(left.session), now(left.session)]
  const after = step(adjusted.session, accelerate)
  const same = step(left.session, accelerate)
  expect(twin).toEqual(before)
  expect([after.step, after.time, after.gear, after.shifting, after.mode]).toEqual([
    same.step,
    same.time,
    same.gear,
    same.shifting,
    same.mode,
  ])
  expect(before.gear).toBeGreaterThan(1)
  // One step on from where it was: no jump back to the start, and none in speed.
  expect(after.position.z - before.position.z).toBeCloseTo(before.forwardSpeed * STEP, 3)
  expect(Math.abs(after.forwardSpeed - before.forwardSpeed)).toBeLessThan(0.1)
  expect(Math.abs(after.engineSpeed - before.engineSpeed)).toBeLessThan(rpm(100))
  expect(Math.abs(after.boost - before.boost)).toBeLessThan(2000)
  expect(before.boost).toBeGreaterThan(50_000)
  for (let i = 0; i < 4; i++) {
    const [a, b] = [after.wheels[i]!.spinAngle, before.wheels[i]!.spinAngle]
    expect(a).toBeGreaterThan(b)
  }
})

test('lowering Boost lets the boost already built fall at the lag’s pace', async () => {
  const { garage, session } = await open({ boostPressure: 1 })
  const before = record(session, accelerate, 8).at(-1)!
  set(garage, { boostPressure: 0 })
  const after = step(session, accelerate)
  expect(after.boost).toBeCloseTo(before.boost * Math.exp(-STEP / 0.5), 6)
})

test('an adjustment keeps a shift in progress and the gearbox mode', async () => {
  const [adjusted, left] = [await open(), await open()]
  for (const { session } of [adjusted, left]) {
    driveUntil(session, accelerate, (s) => s.shifting)
  }
  set(adjusted.garage, { displacement: 2.5 })
  const shifts = [adjusted, left].map(({ session }) =>
    record(session, accelerate, 1).map((s) => s.shifting),
  )
  expect(shifts[0]).toEqual(shifts[1])

  step(adjusted.session, { ...accelerate, switchMode: true })
  set(adjusted.garage, { displacement: 3 })
  expect(step(adjusted.session, accelerate).mode).toBe('manual')
})

test.each<[string, Changes]>([
  ['the values already there', {}],
  ['Turbo lag at no boost', { turboLag: 1.5 }],
])('an adjustment to %s leaves the drive identical', async (_name, changes) => {
  const [adjusted, left] = [await open(), await open()]
  // Across the launch, several shifts, the limiter and the brakes.
  const phases: HeldControls[] = [accelerate, accelerate, accelerate, { ...none, brake: true }]
  for (const [i, held] of phases.entries()) {
    for (let j = 0; j < 4 / STEP; j++) {
      // Every quarter of a second, so that some fall in a shift.
      if (j % 30 === 0) {
        set(adjusted.garage, changes)
        // Straight to the Drive session too, as the Garage only passes on changes.
        adjusted.session.adjust(adjusted.garage.setup())
      }
      expect(step(adjusted.session, held), `phase ${i}, step ${j}`).toEqual(
        step(left.session, held),
      )
    }
  }
})

test('the Automatic follows the new values at once', async () => {
  const late: Changes = { peakTorqueSpeed: 5500, engineSpeedLimit: 9000 }
  /** The engine speed at the first change up. */
  const firstShift = (session: DriveSession) => {
    let before = now(session)
    for (;;) {
      const after = step(session, accelerate)
      if (after.gear > before.gear && before.gear === 2) return before.engineSpeed
      before = after
    }
  }
  const stock = firstShift((await open()).session)
  const fresh = firstShift((await open(late)).session)
  expect(fresh).toBeGreaterThan(stock + rpm(1500))

  const adjusted = await open()
  driveUntil(adjusted.session, accelerate, (s) => s.gear === 2 && !s.shifting)
  set(adjusted.garage, late)
  expect(firstShift(adjusted.session)).toBeCloseTo(fresh, -1)
})

test.each<[string, HeldControls, boolean]>([
  ['in Automatic', accelerate, false],
  ['in Manual', accelerate, true],
  ['coasting', none, true],
])(
  'lowering the RPM limit below the engine speed cuts the engine, %s',
  async (_name, held, manual) => {
    const { garage, session } = await open()
    if (manual) step(session, { ...none, switchMode: true })
    driveUntil(session, accelerate, (s) => s.engineSpeed > rpm(6000) && !s.shifting)
    if (held === none) record(session, none, 0.1)
    const before = now(session)
    set(garage, { engineSpeedLimit: 5000 })
    const run = record(session, held, 8)

    // Cut: it resists, or gives nothing while a change up starts.
    expect(run[1]!.engineTorque).toBeLessThanOrEqual(0)
    for (const s of run.slice(1)) if (s.engineSpeed > rpm(5000)) expect(s.engineTorque).toBeLessThanOrEqual(0)
    // It falls from where it was, not to the limit in one step.
    expect(run[1]!.engineSpeed).toBeGreaterThan(before.engineSpeed - rpm(200))
    expect(largestJump(run)).toBeLessThan(rpm(200))
    for (const s of run) expect(Number.isFinite(s.forwardSpeed)).toBe(true)
    const settled = run.slice(Math.round(4 / STEP))
    for (const s of settled) expect(s.engineSpeed).toBeLessThanOrEqual(rpm(5000) * 1.02 + 1e-9)
    if (!manual) expect(gearChanges(run)[0]).toBeGreaterThan(before.gear)
    else expect(run.at(-1)!.gear).toBe(before.gear)
  },
)

test('lowering the RPM limit with the handbrake on or mid-shift makes no jump', async () => {
  for (const moment of ['handbrake', 'shift']) {
    const { garage, session } = await open()
    let held = accelerate
    if (moment === 'handbrake') {
      held = { ...accelerate, handbrake: true }
      driveUntil(session, held, (s) => s.engineSpeed > rpm(6200))
    } else {
      driveUntil(session, held, (s) => s.shifting)
    }
    set(garage, { engineSpeedLimit: 5000 })
    expect(largestJump(record(session, held, 3)), moment).toBeLessThan(rpm(200))
  }
})

const everything: Changes = {
  displacement: 3,
  engineSpeedLimit: 8000,
  peakTorqueSpeed: 5000,
  boostPressure: 0.8,
  turboLag: 0.9,
  throttleResponse: 0.2,
  powerDelivery: 60,
}

/** Both drives are the same now and for the next seconds of full throttle. */
function expectSameDrive(a: DriveSession, b: DriveSession) {
  expect(now(a)).toEqual(now(b))
  for (let i = 0; i < 8 / STEP; i++) expect(step(a, accelerate)).toEqual(step(b, accelerate))
}

test('after Reset the drive equals a fresh drive with the adjusted values', async () => {
  const used = await open()
  record(used.session, accelerate, 6)
  set(used.garage, everything)
  record(used.session, accelerate, 2)
  step(used.session, { ...none, reset: true })
  expectSameDrive(used.session, (await open(everything)).session)
})

test('a Reset for the same step as an adjustment restarts with the new values', async () => {
  const used = await open()
  record(used.session, accelerate, 6)
  set(used.garage, everything)
  expect(step(used.session, { ...none, reset: true }).engineSpeedLimit).toBe(rpm(8000))
  expectSameDrive(used.session, (await open(everything)).session)
})

test('a load drops an adjustment still waiting', async () => {
  const used = await open()
  record(used.session, accelerate, 2)
  set(used.garage, everything)
  used.garage.load({ kind: 'ready-made', name: 'Stock' })
  used.garage.loadWithoutSaving()
  expectSameDrive(used.session, (await open()).session)
})

/** Keys and adjustments change on sixths of a second, which all three frame rates share. */
async function at(framesPerSecond: number) {
  const { garage, session } = await open()
  const changes: Record<number, Changes> = {
    12: { boostPressure: 1 },
    18: { displacement: 3, peakTorqueSpeed: 5000 },
    24: { engineSpeedLimit: 5000 },
    30: { engineSpeedLimit: 9000, powerDelivery: 40 },
    36: { turboLag: 1.5, throttleResponse: 0.5 },
  }
  let frame = session.advance(0, none)
  const sixths: Snapshot[] = []
  for (let i = 0; i < 48; i++) {
    set(garage, changes[i] ?? {})
    for (let j = 0; j < framesPerSecond / 6; j++) {
      frame = session.advance(1 / framesPerSecond, accelerate)
    }
    sixths.push(frame.current)
  }
  return sixths
}

test('the same adjustments give the same drive at 30, 60 and 144 frames per second', async () => {
  const slow = await at(30)
  expect(slow.at(-1)!.step).toBe(Math.round(8 / STEP))
  expect(await at(60)).toEqual(slow)
  expect(await at(144)).toEqual(slow)
})
