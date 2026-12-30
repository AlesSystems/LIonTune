/** What each gear and drivetrain control does, set in the Garage model during a drive. */
import { describe, expect, test } from 'vitest'
import { createGarage, type Garage } from '../src/garage/garage'
import {
  allowedValues,
  controls,
  createDriveSession,
  GEAR_GAP,
  STEP,
  stockSetup,
  stockValues,
  testingGround,
  type ControlId,
  type Drivetrain,
  type DriveSession,
  type HeldControls,
  type NumberControl,
  type Setup,
  type Snapshot,
  type TunedValues,
} from '../src/simulation/driveSession'
import { accelerate, gearChanges, named, none, now, record, step } from './driving'
import { rpm, wheelTorque } from './handCalculations'

/** Room to drive straight or circle in. */
const field = {
  ...testingGround,
  straight: { minX: -500, maxX: 500, minZ: -1000, maxZ: 20_000 },
}

type Changes = Partial<Record<ControlId, number | Drivetrain>>
const GEARS = ['gear1', 'gear2', 'gear3', 'gear4', 'gear5'] as const

function set(garage: Garage, changes: Changes) {
  for (const [id, value] of Object.entries(changes)) garage.set(id as ControlId, value)
}
function tuned(changes: Changes) {
  const garage = createGarage()
  set(garage, changes)
  return garage
}
const gearsOf = (values: Readonly<TunedValues>) => GEARS.map((id) => values[id])

/**
 * A drive with the Garage connected to it, as in the app. `fixed` changes what no
 * control does, for the hand calculations.
 */
async function open(changes: Changes = {}, fixed: Partial<Setup> = {}) {
  const garage = tuned(changes)
  const session = await createDriveSession({ ...garage.setup(), ...fixed }, field)
  const adjust = (next: Changes) => {
    set(garage, next)
    session.adjust({ ...garage.setup(), ...fixed })
  }
  return { garage, session, adjust }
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

/** In Manual, at full throttle up to a speed in 1st and 2nd, then into `gear`. */
function manualIn(session: DriveSession, gear: number, speed: number) {
  step(session, { ...none, switchMode: true })
  for (let next = 2; next <= gear; next++) {
    driveUntil(session, accelerate, (s) => s.forwardSpeed >= (speed * (next - 1)) / gear)
    step(session, { ...accelerate, shiftUp: true })
    record(session, accelerate, 0.4)
  }
  driveUntil(session, accelerate, (s) => s.forwardSpeed >= speed)
}

/** The engine speed that goes with the rear wheels' speed in a gear, in rad/s. */
const withRearWheels = (s: Snapshot, ratio: number) =>
  ((s.wheels[2]!.spinSpeed + s.wheels[3]!.spinSpeed) / 2) * ratio

/** How far the engine speed ever moves in one step, in rad/s. */
const largestJump = (run: Snapshot[]) =>
  Math.max(...run.slice(1).map((s, i) => Math.abs(s.engineSpeed - run[i]!.engineSpeed)))

/**
 * The most a slipping clutch can move the stock engine in a step: its capacity,
 * 1.5 × 172 N·m, and the engine's own torque, on 0.12 kg·m².
 */
const CLUTCH_JUMP = (STEP * 2.5 * 172) / 0.12

/** Still on the ground and upright, and on from where it was without a jump. */
function expectSound(run: Snapshot[]) {
  for (const [i, s] of run.entries()) {
    const { x, z } = s.orientation
    for (const value of [s.position.x, s.position.y, s.position.z, s.forwardSpeed, s.engineSpeed]) {
      expect(Number.isFinite(value)).toBe(true)
    }
    for (const wheel of s.wheels) expect(Number.isFinite(wheel.spinSpeed)).toBe(true)
    expect(1 - 2 * (x * x + z * z)).toBeGreaterThan(0.95)
    const before = run[i - 1]
    if (!before) continue
    const moved = Math.hypot(s.position.x - before.position.x, s.position.z - before.position.z)
    expect(moved).toBeLessThan(Math.hypot(before.groundVelocity.x, before.groundVelocity.z) * STEP + 0.01)
    const [a, b] = [before.groundVelocity, s.groundVelocity]
    // 4 g, far more than the tyres can give.
    expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeLessThan(40 * STEP)
  }
}

/** Each control with the spec's group, unit, Stock value and limits. */
const SPEC: [ControlId, string, string, number, number, number][] = [
  ['gear1', 'Transmission', '', 3.6, 0.5, 5],
  ['gear2', 'Transmission', '', 2.1, 0.5, 5],
  ['gear3', 'Transmission', '', 1.4, 0.5, 5],
  ['gear4', 'Transmission', '', 1.03, 0.5, 5],
  ['gear5', 'Transmission', '', 0.82, 0.5, 5],
  ['finalDrive', 'Transmission', '', 4.1, 2.5, 6],
  ['torqueSplit', 'Drivetrain', '%', 40, 10, 90],
  ['differentialLock', 'Drivetrain', '%', 0, 0, 100],
]

describe('the gear and drivetrain controls', () => {
  test('come after the engine’s, turbo’s and ECU’s', () => {
    expect(controls.slice(7, 16).map((control) => control.id)).toEqual([
      ...GEARS,
      'finalDrive',
      'drivetrain',
      'torqueSplit',
      'differentialLock',
    ])
  })

  test.each(SPEC)('%s is in %s, stock %d, from %d to %d', (id, group, unit, stock, min, max) => {
    const control = controls.find((control) => control.id === id) as NumberControl
    expect([control.group, control.unit, control.min, control.max]).toEqual([group, unit, min, max])
    expect(control.show(Number(stockValues[id]))).toBeCloseTo(stock, 9)
  })

  test('the driven wheels are FWD, RWD or AWD, and RWD in the Stock setup', () => {
    const control = controls.find((control) => control.id === 'drivetrain')!
    expect(control.kind === 'choice' && control.options).toEqual(['FWD', 'RWD', 'AWD'])
    expect(stockValues.drivetrain).toBe('RWD')
    expect(tuned({ drivetrain: 'AWD' }).setup().drivetrain).toBe('AWD')
    expect(tuned({ drivetrain: '4WD' as Drivetrain }).state().values.drivetrain).toBe('RWD')
  })

  test.each(SPEC.slice(5))('%s stops at its limits', (id, _group, _unit, _stock, min, max) => {
    const control = controls.find((control) => control.id === id) as NumberControl
    const shown = (value: number) => control.show(Number(tuned({ [id]: value }).state().values[id]))
    expect([shown(-1000), shown(1000)]).toEqual([expect.closeTo(min, 9), expect.closeTo(max, 9)])
  })

  test.each<[ControlId, number, number]>([
    ['gear1', 2.15, 5],
    ['gear2', 1.45, 3.55],
    ['gear3', 1.08, 2.05],
    ['gear4', 0.87, 1.35],
    ['gear5', 0.5, 0.98],
  ])('%s stops 0.05 short of its neighbours, at %d and %d', (id, lowest, highest) => {
    for (const [typed, expected] of [
      [0.1, lowest],
      [9, highest],
      [lowest, lowest],
      [highest, highest],
    ] as const) {
      const garage = tuned({ [id]: typed })
      expect(garage.state().values).toEqual({ ...stockValues, [id]: expected })
    }
    expect(tuned({ [id]: NaN }).state().values).toEqual(stockValues)
  })

  test('Torque split needs AWD, and keeps its value without it', () => {
    const reason = (drivetrain: Drivetrain) => {
      const values = tuned({ drivetrain }).state().values
      return controls.find((control) => control.id === 'torqueSplit')!.inactive!(values)
    }
    expect([reason('FWD'), reason('RWD'), reason('AWD')]).toEqual(['Needs AWD', 'Needs AWD', undefined])
    const garage = tuned({ drivetrain: 'AWD', torqueSplit: 65 })
    garage.set('drivetrain', 'RWD')
    expect(garage.state().values.torqueSplit).toBe(0.65)
  })

  test('Back to stock for one gear stops at a tuned neighbour, and for the group it doesn’t', () => {
    const garage = tuned({ gear2: 1.5, gear1: 1.6, finalDrive: 5 })
    garage.backToStock(['gear2'])
    expect(gearsOf(garage.state().values)).toEqual([1.6, 1.55, 1.4, 1.03, 0.82])
    garage.backToStock(['gear1'])
    expect(gearsOf(garage.state().values)).toEqual([3.6, 1.55, 1.4, 1.03, 0.82])
    set(garage, { gear1: 1.6 })
    garage.backToStock(['gear1', 'gear2', 'finalDrive'])
    expect(garage.state().values).toEqual(stockValues)
    expect(garage.setup()).toStrictEqual({ ...stockSetup })
  })

  test('each Ready-made setup shows its values, and they build it', () => {
    for (const name of ['Turbo AWD', 'Turbo FWD', 'Turbo RWD, locked differential']) {
      const garage = tuned({ gear1: 4, drivetrain: 'FWD' })
      garage.load({ kind: 'ready-made', name })
      garage.loadWithoutSaving()
      expect(garage.setup()).toStrictEqual({ ...named(name) })
    }
    const garage = tuned({})
    garage.load({ kind: 'ready-made', name: 'Turbo RWD' })
    set(garage, { drivetrain: 'AWD' })
    expect(garage.setup()).toStrictEqual({ ...named('Turbo AWD') })
  })
})

/** Ordered, spaced and within limits. */
function expectAllowedGears(gears: number[]) {
  for (const gear of gears) {
    expect(gear).toBeGreaterThanOrEqual(0.5)
    expect(gear).toBeLessThanOrEqual(5)
  }
  for (let i = 1; i < gears.length; i++) {
    expect(gears[i - 1]! - gears[i]!).toBeGreaterThanOrEqual(GEAR_GAP - 1e-9)
  }
}

describe('a whole set of gears', () => {
  const repaired = (gears: number[]) =>
    gearsOf(
      allowedValues({
        ...stockValues,
        ...Object.fromEntries(GEARS.map((id, i) => [id, gears[i]])),
      }),
    )

  test.each([
    [[3.6, 2.1, 1.4, 1.03, 0.82]],
    // Exactly 0.05 apart, where rounding says 2.10 - 2.05 is less.
    [[2.15, 2.1, 2.05, 2, 1.95]],
    [[0.7, 0.65, 0.6, 0.55, 0.5]],
    [[5, 4.95, 4.9, 4.85, 4.8]],
  ])('that is allowed stays as it is: %j', (gears) => {
    expect(repaired(gears)).toEqual(gears)
  })

  test.each([
    [[0.82, 1.03, 1.4, 2.1, 3.6]],
    [[2, 2, 2, 2, 2]],
    [[0.5, 0.5, 0.5, 0.5, 0.5]],
    [[5, 5, 5, 5, 5]],
    [[99, -1, 99, -1, 99]],
    [[NaN, 4.9, NaN, 0.1, NaN]],
    [[3.6, 3.58, 1.4, 1.41, 0.82]],
  ])('that isn’t is put in order: %j', (gears) => {
    const once = repaired(gears)
    expectAllowedGears(once)
    expect(repaired(once)).toEqual(once)
  })

  test('any set at all is put in order', () => {
    let seed = 1
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
    for (let i = 0; i < 2000; i++) {
      expectAllowedGears(repaired(GEARS.map(() => Math.round(random() * 600) / 100)))
    }
  })
})

/**
 * Turns of the engine per turn of the wheels, from the torques: what the wheels
 * get, over what the engine gives the clutch less the losses (15 % for RWD).
 */
function gearingFromForce(values: Setup, run: Snapshot[]) {
  const steps = run.length - 1
  const spinUp = (run.at(-1)!.engineSpeed - run[0]!.engineSpeed) / (steps * STEP)
  let engine = 0
  let wheels = 0
  for (let j = 1; j < run.length; j++) {
    engine += run[j]!.engineTorque / steps
    // The rear ones are driven. The front ones only roll.
    for (let i = 2; i < 4; i++) wheels += wheelTorque(values, run[j - 1]!, run[j]!, i) / steps
  }
  return wheels / ((engine - values.engineInertia * spinUp) * 0.85)
}

test.each<[number, number, number]>([
  [1, 3, 4.1],
  [2, 2.5, 4.1],
  [3, 1.8, 4.1],
  [4, 1.3, 4.1],
  [5, 0.9, 4.1],
  [3, 1.4, 3],
  [3, 1.4, 5.5],
])('in gear %i, a ratio of %d and final drive %d give that much drive force', async (gear, ratio, finalDrive) => {
  // Grippy enough that no wheel comes near Peak grip.
  const fixed = { peakGrip: 2 }
  const { session, adjust, garage } = await open({}, fixed)
  manualIn(session, gear, 10 + 4 * gear)
  adjust({ [GEARS[gear - 1]!]: ratio, finalDrive })
  record(session, accelerate, 0.4)
  const run = record(session, accelerate, 0.3)
  for (const s of run) expect([s.gear, s.shifting]).toEqual([gear, false])
  expect(gearingFromForce({ ...garage.setup(), ...fixed }, run) / (ratio * finalDrive)).toBeCloseTo(1, 2)
  const last = run.at(-1)!
  expect(Math.abs(last.engineSpeed - withRearWheels(last, ratio * finalDrive))).toBeLessThan(1e-5)
})

test.each<[number, Changes]>([
  [1, { finalDrive: 6 }],
  [1, { gear1: 4.5 }],
  [2, { gear2: 3 }],
  [3, { gear1: 3.5, gear2: 2.5, gear3: 2, finalDrive: 6 }],
  [4, { gear1: 3.5, gear2: 2.5, gear3: 2, gear4: 1.6, finalDrive: 6 }],
  [5, { gear1: 3.5, gear2: 2.5, gear3: 2, gear4: 1.6, gear5: 1.3, finalDrive: 6 }],
])('in gear %i with %j the road speed at the RPM limit follows from the gearing', async (gear, changes) => {
  const { session, adjust, garage } = await open()
  manualIn(session, gear, 4 * gear)
  adjust(changes)
  const run = record(session, accelerate, 12)
  const { gearRatios, finalDrive } = garage.setup()
  const spin = rpm(6500) / (gearRatios[gear - 1]! * finalDrive)
  // The fastest it ever goes is at the limiter.
  const settled = run.slice(Math.round(1 / STEP))
  const fastest = Math.max(...settled.map((s) => s.wheels[2]!.spinSpeed))
  // The limiter acts within a step of the limit, so it overshoots a little in 1st.
  expect(fastest / spin).toBeGreaterThan(0.995)
  expect(fastest / spin).toBeLessThan(1.01)
  const speed = Math.max(...settled.map((s) => s.forwardSpeed))
  // The road speed is that less the rear tyres' slip.
  expect(speed).toBeGreaterThan(spin * stockSetup.wheelRadius * 0.95)
  expect(speed).toBeLessThan(spin * stockSetup.wheelRadius * 1.005)
})

/** Each axle's share of the drive torque, over half a second of full throttle. */
function frontTorque(values: Setup, run: Snapshot[]) {
  const sums = [0, 1, 2, 3].map((i) =>
    run.slice(1).reduce((sum, after, j) => sum + wheelTorque(values, run[j]!, after, i), 0),
  )
  return (sums[0]! + sums[1]!) / sums.reduce((sum, t) => sum + t)
}

test('the driven wheels and Torque split changed mid-drive send the torque where they say', async () => {
  const fixed = { peakGrip: 2 }
  const { session, adjust, garage } = await open({}, fixed)
  manualIn(session, 2, 12)
  for (const [changes, front] of [
    [{ drivetrain: 'AWD' }, 0.4],
    [{ torqueSplit: 70 }, 0.7],
    [{ torqueSplit: 20 }, 0.2],
    [{ drivetrain: 'FWD' }, 1],
    [{ drivetrain: 'RWD' }, 0],
  ] as const) {
    adjust(changes)
    record(session, accelerate, 0.3)
    const run = record(session, accelerate, 0.2)
    expect(frontTorque({ ...garage.setup(), ...fixed }, run), JSON.stringify(changes)).toBeCloseTo(front, 2)
  }
})

/** How far apart the two wheels of an axle ever turn, in rad/s. */
const apart = (run: Snapshot[], left: number) =>
  Math.max(...run.map((s) => Math.abs(s.wheels[left]!.spinSpeed - s.wheels[left + 1]!.spinSpeed)))

/** Circles left at 8 m/s, changes the lock and then floors it. */
async function outOfCorner(differentialLock: number) {
  const { session, adjust } = await open({ boostPressure: 1 }, { maxSteerAngle: (8 * Math.PI) / 180 })
  const left = { ...accelerate, steerLeft: true }
  let snapshot = driveUntil(session, accelerate, (s) => s.forwardSpeed >= 8)
  for (let i = 0; i < 2 / STEP; i++) {
    snapshot = step(session, { ...left, accelerate: snapshot.forwardSpeed < 8 })
  }
  adjust({ differentialLock })
  return record(session, left, 2)
}

test('Differential lock changed in a corner: locked, one speed; in between, between', async () => {
  const [openRun, between, locked] = [await outOfCorner(0), await outOfCorner(20), await outOfCorner(100)]
  // From the first step the lock is in.
  expect(apart(locked.slice(1), 2)).toBeLessThan(1e-3)
  expect(apart(between, 2)).toBeGreaterThan(1)
  expect(apart(between, 2)).toBeLessThan(apart(openRun, 2) * 0.97)
  const gained = (run: Snapshot[]) => run.at(-1)!.forwardSpeed - run[0]!.forwardSpeed
  expect(gained(locked)).toBeGreaterThan(gained(openRun) * 1.2)
  expect(gained(between)).toBeGreaterThan(gained(openRun) * 1.05)
})

test.each<[string, Changes]>([
  ['RWD, locked', { differentialLock: 100 }],
  ['AWD with other gearing', { drivetrain: 'AWD', torqueSplit: 60, finalDrive: 5, gear2: 2.5 }],
  ['FWD, half locked', { drivetrain: 'FWD', differentialLock: 50 }],
])('a drive adjusted to %s before it starts is a fresh drive with those values', async (_, changes) => {
  const adjusted = await open()
  adjusted.adjust(changes)
  const fresh = await open(changes)
  for (let i = 0; i < 4 / STEP; i++) {
    const held = i < 3 / STEP ? accelerate : { ...accelerate, steerLeft: true }
    expect(step(adjusted.session, held)).toEqual(step(fresh.session, held))
  }
})

test.each<[string, Changes, Changes]>([
  ['the same values, AWD and half locked', { drivetrain: 'AWD', differentialLock: 50 }, {}],
  ['another Torque split in RWD', { differentialLock: 30 }, { torqueSplit: 80 }],
  ['another Torque split in FWD', { drivetrain: 'FWD' }, { torqueSplit: 15 }],
])('an adjustment to %s leaves the drive identical', async (_, start, change) => {
  const [adjusted, left] = [await open(start), await open(start)]
  for (let i = 0; i < 8 / STEP; i++) {
    const held = i < 6 / STEP ? { ...accelerate, steerLeft: i > 3 / STEP } : { ...none, brake: true }
    // Often enough that some fall in a change of gear.
    if (i % 25 === 0) adjusted.adjust(change)
    expect(step(adjusted.session, held), `step ${i}`).toEqual(step(left.session, held))
  }
})

test.each([3, 5.8])(
  'a final drive of %d at speed keeps the road speed and brings the engine to the new RPM',
  async (finalDrive) => {
    const { session, adjust } = await open()
    manualIn(session, 3, 18)
    const before = now(session)
    adjust({ finalDrive })
    const run = [before, ...record(session, accelerate, 0.5).slice(1)]
    expectSound(run)
    expect(largestJump(run)).toBeLessThan(CLUTCH_JUMP)
    // One step on, the Sedan has its speed still.
    expect(Math.abs(run[1]!.forwardSpeed - before.forwardSpeed)).toBeLessThan(0.15)
    const last = run.at(-1)!
    expect(Math.abs(last.engineSpeed - withRearWheels(last, 1.4 * finalDrive))).toBeLessThan(1e-5)
    expect(last.gear).toBe(3)
  },
)

// A change of gear takes 36 steps: at its start, halfway and at the last one.
test.each([1, 18, 35])(
  'new gearing %i steps into a change of gear keeps the change and makes no jump',
  async (into) => {
    for (const changes of [{ finalDrive: 6 }, { finalDrive: 2.5 }, { drivetrain: 'FWD' }] as const) {
      const { session, adjust } = await open({ boostPressure: 0 })
      driveUntil(session, accelerate, (s) => s.shifting)
      const start = now(session)
      record(session, accelerate, (into - 1) * STEP)
      const before = now(session)
      adjust(changes)
      const run = record(session, accelerate, 1)
      expect(largestJump([before, ...run.slice(1)])).toBeLessThan(CLUTCH_JUMP)
      const stillShifting = run.slice(1).filter((s) => s.shifting && s.gear === start.gear).length
      expect(stillShifting).toBe(36 - into)
    }
  },
)

test('a shorter gearing that over-revs makes the Automatic change up', async () => {
  const { session, adjust } = await open()
  const before = driveUntil(session, accelerate, (s) => s.gear === 2 && s.engineSpeed > rpm(5200))
  adjust({ finalDrive: 6 })
  const run = record(session, accelerate, 1.5)
  expectSound(run)
  expect(gearChanges(run)[0]).toBeGreaterThan(before.gear)
  expect(largestJump(run)).toBeLessThan(CLUTCH_JUMP)
  for (const s of run) expect(s.engineSpeed).toBeLessThanOrEqual(rpm(6500) * 1.02)
})

test.each<[string, Changes]>([
  ['final drive', { finalDrive: 6 }],
  ['gear', { gear3: 2.05 }],
])('a shorter %s that over-revs in Manual opens the clutch and cuts the engine', async (_, changes) => {
  const { session, adjust, garage } = await open()
  manualIn(session, 3, 30)
  const before = driveUntil(session, accelerate, (s) => s.forwardSpeed >= 36)
  adjust(changes)
  const run = [before, ...record(session, accelerate, 1.5).slice(1)]
  expectSound(run)
  expect(largestJump(run)).toBeLessThan(rpm(200))
  const { gearRatios, finalDrive } = garage.setup()
  for (const s of run.slice(1)) {
    expect(s.gear).toBe(3)
    expect(withRearWheels(s, gearRatios[2]! * finalDrive)).toBeGreaterThan(rpm(6500) * 1.02)
    expect(s.engineSpeed).toBeLessThanOrEqual(rpm(6500))
  }
  // The limiter cuts it, and no drive reaches the wheels.
  expect(run.some((s) => s.engineTorque <= 0)).toBe(true)
  expect(run.at(-1)!.forwardSpeed).toBeLessThan(before.forwardSpeed)
})

test('the Automatic shifts by the new final drive at once', async () => {
  /** The road speed at the change up from 2nd. */
  const fromSecond = (session: DriveSession) => {
    let before = now(session)
    for (;;) {
      const after = step(session, accelerate)
      if (before.gear === 2 && after.gear === 3) return before.forwardSpeed
      before = after
    }
  }
  const stock = fromSecond((await open()).session)
  const adjusted = await open()
  driveUntil(adjusted.session, accelerate, (s) => s.gear === 2 && !s.shifting)
  adjusted.adjust({ finalDrive: 5 })
  // The same engine speed, so the road speed falls as the final drive rises.
  expect(fromSecond(adjusted.session) / stock).toBeCloseTo(4.1 / 5, 1)
})

const TURNS: Drivetrain[] = ['FWD', 'AWD', 'RWD', 'FWD', 'RWD', 'AWD', 'FWD']

test.each<[string, HeldControls, number]>([
  ['at speed', accelerate, 0],
  ['in a corner', { ...accelerate, steerLeft: true }, 0],
  ['with the handbrake held', { ...accelerate, handbrake: true, steerRight: true }, 0],
  ['during a change of gear', accelerate, 0],
  ['with a locked differential', { ...accelerate, steerLeft: true }, 100],
])('the driven wheels can be switched every way %s', async (when, held, differentialLock) => {
  const { session, adjust } = await open({ boostPressure: 1, differentialLock })
  driveUntil(session, accelerate, (s) => s.forwardSpeed >= 22)
  record(session, held, 0.3)
  const run = [now(session)]
  for (const drivetrain of TURNS) {
    if (when === 'during a change of gear') driveUntil(session, held, (s) => s.shifting || s.forwardSpeed > 50)
    run.push(now(session))
    adjust({ drivetrain })
    run.push(...record(session, held, 0.25).slice(1))
  }
  for (let i = 1; i < run.length; i++) {
    if (run[i]!.step === run[i - 1]!.step + 1) expectSound([run[i - 1]!, run[i]!])
  }
  run.push(...record(session, accelerate, 1))
  expectSound(run.slice(-100))
})

test('switching to FWD with the handbrake held closes the clutch on the front wheels', async () => {
  const { session, adjust } = await open()
  driveUntil(session, accelerate, (s) => s.forwardSpeed >= 20)
  const held = { ...accelerate, handbrake: true }
  record(session, held, 0.5)
  adjust({ drivetrain: 'FWD' })
  const last = record(session, held, 0.6).at(-1)!
  const front = (last.wheels[0]!.spinSpeed + last.wheels[1]!.spinSpeed) / 2
  const gearing = stockSetup.gearRatios[last.gear - 1]! * stockSetup.finalDrive
  expect(Math.abs(last.engineSpeed - front * gearing)).toBeLessThan(1e-5)
})

const CHANGED: Changes = {
  gear1: 3,
  gear2: 2.2,
  finalDrive: 4.8,
  drivetrain: 'AWD',
  torqueSplit: 65,
  differentialLock: 40,
}

test('after Reset the drive equals a fresh drive with the new gearing and drivetrain', async () => {
  const used = await open()
  record(used.session, accelerate, 3)
  used.adjust(CHANGED)
  record(used.session, accelerate, 1)
  step(used.session, { ...none, reset: true })
  const fresh = await open(CHANGED)
  expect(now(used.session)).toEqual(now(fresh.session))
  for (let i = 0; i < 4 / STEP; i++) {
    expect(step(used.session, accelerate)).toEqual(step(fresh.session, accelerate))
  }
})

test('the same changes give the same drive at 30, 60 and 144 frames per second', async () => {
  async function at(framesPerSecond: number) {
    const { session, adjust } = await open()
    const changes: Record<number, Changes> = {
      12: { finalDrive: 5 },
      18: { drivetrain: 'AWD', differentialLock: 50 },
      24: CHANGED,
      30: { drivetrain: 'FWD', differentialLock: 0 },
    }
    let frame = session.advance(0, none)
    const sixths: Snapshot[] = []
    for (let i = 0; i < 36; i++) {
      if (changes[i]) adjust(changes[i]!)
      for (let j = 0; j < framesPerSecond / 6; j++) {
        frame = session.advance(1 / framesPerSecond, accelerate)
      }
      sixths.push(frame.current)
    }
    return sixths
  }
  const slow = await at(30)
  expect(await at(60)).toEqual(slow)
  expect(await at(144)).toEqual(slow)
})

const SHORTEST: Changes = { gear1: 5, gear2: 4.95, gear3: 4.9, gear4: 4.85, gear5: 4.8 }
const LONGEST: Changes = { gear5: 0.5, gear4: 0.55, gear3: 0.6, gear2: 0.65, gear1: 0.7 }
/** From 1st, so that each has made room for the next. */
const raised = Object.fromEntries(GEARS.map((id) => [id, SHORTEST[id]!])) as Changes
const EXTREME: Changes = {
  displacement: 4,
  engineSpeedLimit: 9000,
  peakTorqueSpeed: 5500,
  boostPressure: 2,
  turboLag: 0.1,
}

test.each<[string, Changes]>([
  ['the shortest gears and final drive', { ...raised, finalDrive: 6 }],
  ['the longest gears and final drive', { ...LONGEST, finalDrive: 2.5 }],
  ['AWD with all but 10 % at the back', { drivetrain: 'AWD', torqueSplit: 10, differentialLock: 100 }],
  ['AWD with all but 10 % at the front', { drivetrain: 'AWD', torqueSplit: 90, differentialLock: 100 }],
  ['FWD locked', { drivetrain: 'FWD', differentialLock: 100 }],
  ['the most engine and shortest gearing', { ...EXTREME, ...raised, finalDrive: 6, differentialLock: 100 }],
  ['the most engine and longest gearing', { ...EXTREME, ...LONGEST, finalDrive: 2.5, drivetrain: 'FWD' }],
])('with %s the drive stays finite and the Sedan upright', async (_, changes) => {
  const session = await createDriveSession(tuned(changes).setup(), field)
  const run = record(session, accelerate, 3)
  run.push(...record(session, { ...accelerate, steerLeft: true }, 2).slice(1))
  run.push(...record(session, { ...accelerate, handbrake: true, steerRight: true }, 0.5).slice(1))
  run.push(...record(session, { ...none, brake: true }, 2).slice(1))
  expectSound(run)
})
