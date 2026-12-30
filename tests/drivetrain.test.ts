import { expect, test } from 'vitest'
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
import { G, resistance, rpm, wheelTorque } from './handCalculations'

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

/** Room to drive straight or circle in. */
const field = {
  ...testingGround,
  straight: { minX: -500, maxX: 500, minZ: -500, maxZ: 3000 },
}

const open = (values: Setup = stockSetup) => createDriveSession(values, field)
const now = (session: DriveSession) => session.advance(0, none).current
const step = (session: DriveSession, held: HeldControls) => session.advance(STEP, held).current

/** Holds the keys for a time and returns every snapshot, the first being the one before. */
function record(session: DriveSession, held: HeldControls, seconds: number): Snapshot[] {
  const snapshots = [now(session)]
  for (let i = 0; i < Math.round(seconds / STEP); i++) snapshots.push(step(session, held))
  return snapshots
}

/** Each wheel's drive torque, averaged over the steps of a recording. */
const torques = (values: Setup, run: Snapshot[]) =>
  [0, 1, 2, 3].map(
    (i) =>
      run.slice(1).reduce((sum, after, j) => sum + wheelTorque(values, run[j]!, after, i), 0) /
      (run.length - 1),
  )

/** Gripping well enough that no wheel comes near Peak grip in a straight line. */
const grippy: Setup = { ...stockSetup, peakGrip: 2 }

/** The torques a few seconds into a full-throttle run, in the middle of 2nd. */
async function inSecond(values: Setup) {
  const session = await open(values)
  let snapshot = now(session)
  while (!(snapshot.gear === 2 && !snapshot.shifting)) snapshot = step(session, accelerate)
  record(session, accelerate, 0.3)
  const run = record(session, accelerate, 0.5)
  return { run, wheels: torques(values, run) }
}

test.each([
  ['FWD', 0.4, 1],
  ['RWD', 0.4, 0],
  ['AWD', 0.4, 0.4],
  ['AWD', 0.7, 0.7],
] as const)('%s with a Torque split of %f sends %f to the front', async (
  drivetrain,
  torqueSplit,
  front,
) => {
  const { wheels } = await inSecond({ ...grippy, drivetrain, torqueSplit })
  const total = wheels.reduce((sum, t) => sum + t)
  expect((wheels[0]! + wheels[1]!) / total).toBeCloseTo(front, 2)
  expect(wheels[0]).toBeCloseTo(wheels[1]!, 0)
  expect(wheels[2]).toBeCloseTo(wheels[3]!, 0)
})

test.each([
  ['FWD', 0.88],
  ['RWD', 0.85],
  ['AWD', 0.8],
] as const)('%s passes %f of the engine’s torque to the wheels', async (drivetrain, efficiency) => {
  const values: Setup = { ...grippy, drivetrain }
  const { run, wheels } = await inSecond(values)
  // What the engine gives the clutch, less what its own inertia takes.
  const spinUp =
    (run.at(-1)!.engineSpeed - run[0]!.engineSpeed) / ((run.length - 1) * STEP)
  const clutch =
    run.slice(1).reduce((sum, s) => sum + s.engineTorque, 0) / (run.length - 1) -
    values.engineInertia * spinUp
  const gearing = values.gearRatios[1]! * values.finalDrive
  const total = wheels.reduce((sum, t) => sum + t)
  expect(total / (clutch * gearing)).toBeCloseTo(efficiency, 2)
})

const named = (name: string) => readyMadeSetups.find((choice) => choice.name === name)!.setup

/** The most the tyres can push from a standstill with a share of the torque on the front, in N. */
function mostPush(values: Setup, front: number) {
  const { peakGrip: grip, frontWeightShare } = values
  const weight = values.mass * G
  const transfer = (grip * values.cgHeight) / values.wheelbase
  // Each axle: its share of the push <= grip x (its weight at rest, less or plus
  // the transfer). Only an axle that is driven and can run out sets a limit.
  const limits = [Infinity]
  if (front > 0) limits.push((grip * weight * frontWeightShare) / (front + transfer))
  if (1 - front > transfer) {
    limits.push((grip * weight * (1 - frontWeightShare)) / (1 - front - transfer))
  }
  return Math.min(...limits)
}

test.each([
  ['RWD', 0.4, 0, 8600],
  ['FWD', 0.4, 1, 6490],
  ['AWD', 0.4, 0.4, 13_200],
  ['AWD', 0.7, 0.7, 8700],
  ['AWD', 0.2, 0.2, 11_360],
] as const)(
  '%s with a Torque split of %f pushes from a standstill up to the tyres’ limit',
  async (drivetrain, torqueSplit, front, about) => {
    // Three times the engine, so that its torque passes the peak, and a slow pedal
    // response, so that the body has pitched by the time it gets there.
    const values: Setup = {
      ...stockSetup,
      displacement: 0.006,
      throttleResponse: 1,
      drivetrain,
      torqueSplit,
    }
    const expected = mostPush(values, front)
    expect(Math.abs(expected - about)).toBeLessThan(about * 0.01)

    const run = record(await open(values), accelerate, 2.5)
    // The ground moves the body and spins up the wheels the engine doesn't drive.
    const undriven = drivetrain === 'AWD' ? 0 : 2
    const mass = values.mass + (undriven * values.wheelInertia) / values.wheelRadius ** 2
    const span = 6
    const push = run.slice(span).map((s, i) => {
      const gained = s.forwardSpeed - run[i]!.forwardSpeed
      return (mass * gained) / (span * STEP) + resistance(values, s.forwardSpeed)
    })
    // The body still pitches and bounces, so the load lags or leads the transfer of
    // the hand calculation by a few percent.
    expect(Math.abs(Math.max(...push) - expected)).toBeLessThan(expected * 0.03)
  },
)

test.each([
  [0.7, 'front'],
  [0.2, 'rear'],
] as const)('a Torque split of %f spins the %s wheels first', async (torqueSplit, spinning) => {
  const values: Setup = { ...stockSetup, displacement: 0.006, drivetrain: 'AWD', torqueSplit }
  const run = record(await open(values), accelerate, 2.5)
  const most = (i: number) => Math.max(...run.map((s) => s.wheels[i]!.slip))
  const [fast, slow] = spinning === 'front' ? [most(0), most(2)] : [most(2), most(0)]
  expect(fast).toBeGreaterThan(values.peakSlipRatio)
  expect(slow).toBeLessThan(values.peakSlipRatio)
})

async function secondsToHundred(values: Setup) {
  const run = record(await open(values), accelerate, 14)
  return run.find((s) => s.forwardSpeed >= 100 / 3.6)!.time
}

test('with the turbo AWD reaches 100 km/h first, then RWD, then FWD', async () => {
  const [awd, rwd, fwd] = [
    await secondsToHundred(named('Turbo AWD')),
    await secondsToHundred(named('Turbo RWD')),
    await secondsToHundred(named('Turbo FWD')),
  ]
  expect(awd).toBeLessThan(rwd - 0.2)
  expect(rwd).toBeLessThan(fwd - 0.2)
})

/**
 * Turns left at a speed with a little lock until it settles, then floors it for two
 * seconds, and returns those snapshots. The inside rear wheel is the third.
 */
async function outOfCorner(values: Setup, speed = 8, lock = 8) {
  const session = await open({ ...values, maxSteerAngle: (lock * Math.PI) / 180 })
  const left = { ...accelerate, steerLeft: true }
  let snapshot = now(session)
  while (snapshot.forwardSpeed < speed) snapshot = step(session, accelerate)
  for (let i = 0; i < 2 / STEP; i++) {
    snapshot = step(session, { ...left, accelerate: snapshot.forwardSpeed < speed })
  }
  return record(session, left, 2)
}

const groundSpeed = ({ groundVelocity: { x, z } }: Snapshot) => Math.hypot(x, z)
const gained = (run: Snapshot[]) => groundSpeed(run.at(-1)!) - groundSpeed(run[0]!)
/** The most the two wheels of an axle differ in speed over a run, in rad/s. */
const apart = (run: Snapshot[], axle: 'front' | 'rear') => {
  const i = axle === 'front' ? 0 : 2
  return Math.max(...run.map((s) => Math.abs(s.wheels[i]!.spinSpeed - s.wheels[i + 1]!.spinSpeed)))
}

test('an open differential gives both wheels equal torque, so the inside one spins', async () => {
  const values = named('Turbo RWD')
  // Below Peak grip first: the outer wheel carries more, yet they get the same.
  // A wheel's torque is its tyre's share of the combined slip, plus its spin-up.
  const corner = await outOfCorner({ ...values, boostPressure: 0 }, 8, 6)
  const s = corner[30]!
  const torque = (i: number) => {
    const wheel = s.wheels[i]!
    const x = wheel.slip / values.peakSlipRatio
    const sigma = Math.hypot(x, Math.tan(wheel.slipAngle) / Math.tan(values.peakSlipAngle))
    expect(sigma).toBeLessThan(1)
    const stiffness = Math.tan(Math.PI / (2 * values.tyreShape))
    const force = wheel.load * Math.sin(values.tyreShape * Math.atan(stiffness * sigma))
    const spinUp = (wheel.spinSpeed - corner[29]!.wheels[i]!.spinSpeed) / STEP
    return ((force * x) / sigma) * values.wheelRadius + values.wheelInertia * spinUp
  }
  expect(s.wheels[3]!.load).toBeGreaterThan(s.wheels[2]!.load * 1.3)
  // 10 % for the sideways slip, which the body's turning adds to.
  expect(Math.abs(torque(2) / torque(3) - 1)).toBeLessThan(0.1)

  const spinning = await outOfCorner(values)
  const most = (i: number) => Math.max(...spinning.map((s) => s.wheels[i]!.slip))
  expect(most(2)).toBeGreaterThan(1)
  expect(most(3)).toBeLessThan(values.peakSlipRatio)
})

test('a lock in between lies between open and locked', async () => {
  const run = (differentialLock: number) =>
    outOfCorner({ ...named('Turbo RWD'), differentialLock })
  const [open, between, locked] = [await run(0), await run(0.2), await run(1)]
  expect(apart(locked, 'rear')).toBeLessThan(1e-6)
  expect(apart(between, 'rear')).toBeGreaterThan(1)
  expect(apart(between, 'rear')).toBeLessThan(apart(open, 'rear') * 0.97)
  // Driving hard out of a corner the lock gives more drive.
  expect(gained(locked)).toBeGreaterThan(gained(open) * 1.2)
  expect(gained(between)).toBeGreaterThan(gained(open) * 1.05)
  expect(gained(between)).toBeLessThan(gained(locked) * 0.95)
})

/** Launches, corners, brakes, reverses and uses the handbrake. */
const everything: [HeldControls, number][] = [
  [accelerate, 4],
  [{ ...accelerate, steerLeft: true }, 3],
  [{ ...none, handbrake: true, steerRight: true }, 1],
  [{ ...accelerate, handbrake: true }, 1],
  [accelerate, 2],
  [{ ...none, brake: true }, 6],
  [{ ...none, brake: true, steerLeft: true }, 2],
  [{ ...accelerate, steerRight: true }, 4],
  [none, 2],
]

const drivenAxles = { FWD: ['front'], RWD: ['rear'], AWD: ['front', 'rear'] } as const

test.each(['FWD', 'RWD', 'AWD'] as const)(
  'fully locked in %s, the wheels of each driven axle always turn at one speed',
  async (drivetrain) => {
    const session = await open({ ...named('Turbo RWD'), drivetrain, differentialLock: 1 })
    const run = everything.flatMap(([held, seconds]) => record(session, held, seconds))
    expect(Math.min(...run.map((s) => s.forwardSpeed))).toBeLessThan(-3)
    for (const axle of drivenAxles[drivetrain]) expect(apart(run, axle)).toBeLessThan(1e-3)
    // The other axle is left open.
    if (drivetrain === 'FWD') expect(apart(run, 'rear')).toBeGreaterThan(1)
    if (drivetrain === 'RWD') expect(apart(run, 'front')).toBeGreaterThan(1)
  },
)

/** Speeds up to 20 m/s, then holds the handbrake and the accelerate key. */
async function handbraking(drivetrain: Setup['drivetrain']) {
  const session = await open({ ...stockSetup, drivetrain })
  let snapshot = now(session)
  while (snapshot.forwardSpeed < 20) snapshot = step(session, accelerate)
  return record(session, { ...accelerate, handbrake: true }, 1.2)
}

test.each(['RWD', 'AWD'] as const)(
  'in %s the handbrake opens the clutch and locks only the rear wheels',
  async (drivetrain) => {
    const held = (await handbraking(drivetrain)).at(-1)!
    expect(held.engineSpeed).toBeGreaterThan(stockSetup.engineSpeedLimit - rpm(200))
    const [frontLeft, frontRight, rearLeft, rearRight] = held.wheels
    for (const wheel of [rearLeft!, rearRight!]) expect(wheel.spinSpeed).toBe(0)
    for (const wheel of [frontLeft!, frontRight!]) expect(Math.abs(wheel.slip)).toBeLessThan(0.02)
    expect(held.forwardSpeed).toBeLessThan(18)
  },
)

test('in FWD the front wheels keep pulling with the handbrake on', async () => {
  const run = await handbraking('FWD')
  const held = run.at(-1)!
  // The clutch stays closed: the engine turns with the front wheels.
  const [frontLeft, frontRight, rearLeft] = held.wheels
  const front = (frontLeft!.spinSpeed + frontRight!.spinSpeed) / 2
  const gearing = stockSetup.gearRatios[held.gear - 1]! * stockSetup.finalDrive
  expect(Math.abs(held.engineSpeed - front * gearing)).toBeLessThan(1e-5)
  expect(held.engineTorque).toBeGreaterThan(100)
  expect(frontLeft!.slip).toBeGreaterThan(0)
  expect(rearLeft!.spinSpeed).toBe(0)
})

/** The heading in radians from +Z, positive towards +X. */
const yaw = ({ orientation: q }: Snapshot) =>
  Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y))

test('FWD pulls with its front wheels and runs wider under power than RWD', async () => {
  const run = async (name: string) => outOfCorner(named(name), 8, 12)
  const [fwd, rwd] = [await run('Turbo FWD'), await run('Turbo RWD')]
  const most = (i: number) => Math.max(...fwd.map((s) => s.wheels[i]!.slip))
  expect(most(0)).toBeGreaterThan(0.1)
  expect(most(2)).toBeLessThan(0.02)
  /** Radius of the path at the end, from speed over rate of turning. */
  const radius = (snapshots: Snapshot[]) => {
    const [a, b] = [snapshots.at(-61)!, snapshots.at(-1)!]
    return (groundSpeed(b) * (b.time - a.time)) / Math.abs(yaw(b) - yaw(a))
  }
  expect(radius(fwd)).toBeGreaterThan(radius(rwd) * 1.2)
})

test.each(['FWD', 'RWD', 'AWD'] as const)(
  '%s: the Automatic changes up to 5th and back down, and reverse keeps its top speed',
  async (drivetrain) => {
    // The run covers more than the field.
    const long = { ...field, straight: { ...field.straight, maxZ: 20_000 } }
    const session = await createDriveSession({ ...stockSetup, drivetrain }, long)
    const gears = (run: Snapshot[]) =>
      run.flatMap((s, i) => (i > 0 && run[i - 1]!.gear !== s.gear ? [s.gear] : []))
    expect(gears(record(session, accelerate, 50))).toEqual([2, 3, 4, 5])
    let snapshot = now(session)
    const coasting: Snapshot[] = [snapshot]
    while (snapshot.forwardSpeed > 2) coasting.push((snapshot = step(session, none)))
    expect(gears(coasting)).toEqual([4, 3, 2, 1])
    const backing = record(session, { ...none, brake: true }, 8)
    const slowest = Math.min(...backing.map((s) => s.forwardSpeed))
    expect(slowest).toBeLessThan(-stockSetup.reverseTopSpeed + 1)
    expect(slowest).toBeGreaterThan(-stockSetup.reverseTopSpeed - 0.1)
  },
)

test.each(['FWD', 'RWD', 'AWD'] as const)(
  '%s: lifting off slows the Sedan by the engine braking through the gearing',
  async (drivetrain) => {
    const values: Setup = { ...stockSetup, drivetrain }
    const session = await open(values)
    let snapshot = now(session)
    while (!(snapshot.gear === 2 && snapshot.forwardSpeed >= 21)) {
      snapshot = step(session, accelerate)
    }
    record(session, none, 1)
    const run = record(session, none, 0.5)
    const middle = run[run.length >> 1]!
    expect(middle.gear).toBe(2)
    const slowing = (run[0]!.forwardSpeed - run.at(-1)!.forwardSpeed) / 0.5
    const r = values.wheelRadius
    const ratio = values.gearRatios[1]! * values.finalDrive
    // Losses add to the engine's braking and to its inertia.
    const efficiency = 1 - values.drivetrainLoss[drivetrain]
    const braking =
      (values.engineBraking * values.displacement * (middle.engineSpeed - values.idleSpeed)) /
      (values.engineSpeedLimit - values.idleSpeed)
    const force = (braking * ratio) / efficiency / r + resistance(values, middle.forwardSpeed)
    const mass =
      values.mass +
      (4 * values.wheelInertia) / r ** 2 +
      (values.engineInertia * ratio ** 2) / efficiency / r ** 2
    expect(Math.abs(slowing - force / mass)).toBeLessThan((force / mass) * 0.05)
  },
)

const names = [
  'Stock',
  'Turbo RWD',
  'Turbo FWD',
  'Turbo AWD',
  'Turbo RWD, locked differential',
] as const

test.each(names)('%s: at full throttle in a straight line it does not hunt', async (name) => {
  const run = record(await open(named(name)), accelerate, 40)
  const gears = run.flatMap((s, i) => (i > 0 && run[i - 1]!.gear !== s.gear ? [s.gear] : []))
  expect(gears.length).toBeGreaterThanOrEqual(3)
  expect(gears).toEqual([2, 3, 4, 5].slice(0, gears.length))
})

// In 3rd, where no driven tyre is spinning any more.
test.each(names)('%s: braking from full throttle locks no wheel', async (name) => {
  const session = await open(named(name))
  let snapshot = now(session)
  while (!(snapshot.gear === 3 && !snapshot.shifting && snapshot.engineSpeed >= rpm(5500))) {
    snapshot = step(session, accelerate)
    expect(snapshot.time).toBeLessThan(30)
  }
  while (snapshot.forwardSpeed > 1) {
    snapshot = step(session, { ...none, brake: true })
    for (const wheel of snapshot.wheels) {
      expect(wheel.spinSpeed).toBeGreaterThan(0)
      expect(wheel.slip).toBeGreaterThan(-stockSetup.peakSlipRatio)
    }
  }
})

test.each(['Turbo AWD', 'Turbo RWD, locked differential'])(
  '%s gives the same drive at 30, 60 and 144 frames per second and in two sessions',
  async (name) => {
    /** Keys change on sixths of a second, which all three frame rates share. */
    const keys = (sixth: number): HeldControls => {
      if (sixth < 18) return accelerate
      if (sixth < 30) return { ...accelerate, steerLeft: true }
      if (sixth < 34) return { ...accelerate, handbrake: true, steerRight: true }
      if (sixth < 48) return { ...none, brake: true }
      return accelerate
    }
    async function at(framesPerSecond: number) {
      const session = await open(named(name))
      const sixths: Snapshot[] = []
      let frame = session.advance(0, none)
      for (let i = 0; i < 60; i++) {
        for (let j = 0; j < framesPerSecond / 6; j++) {
          frame = session.advance(1 / framesPerSecond, keys(i))
        }
        sixths.push(frame.current)
      }
      return sixths
    }
    const slow = await at(30)
    expect(await at(30)).toEqual(slow)
    expect(await at(60)).toEqual(slow)
    expect(await at(144)).toEqual(slow)
  },
)

test('changing the setup’s losses after a drive is created does not change it', async () => {
  const values = { ...stockSetup, drivetrainLoss: { ...stockSetup.drivetrainLoss } }
  const session = await open(values)
  values.drivetrainLoss.RWD = 1
  step(session, { ...none, reset: true })
  expect(record(session, accelerate, 1)).toEqual(record(await open(), accelerate, 1))
})

test.each([
  ['Turbo FWD', 25],
  ['Turbo AWD', 50],
] as const)('%s: at full throttle steering round %i m it does not hunt', async (name, radius) => {
  const session = await open(named(name))
  let snapshot = now(session)
  let yawRate = 0
  const gears: number[] = []
  for (let i = 0; i < 20 / STEP; i++) {
    const wanted = Math.max(3, groundSpeed(snapshot)) / radius
    const next = step(session, {
      ...accelerate,
      steerLeft: yawRate < wanted,
      steerRight: yawRate > wanted * 1.15,
    })
    yawRate = 0.9 * yawRate + (0.1 * (yaw(next) - yaw(snapshot))) / STEP
    if (next.gear !== snapshot.gear) gears.push(next.gear)
    snapshot = next
  }
  expect(gears.length).toBeGreaterThanOrEqual(2)
  expect(gears).toEqual([2, 3, 4, 5].slice(0, gears.length))
})
