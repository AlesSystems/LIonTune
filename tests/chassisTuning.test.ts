/** Tuning the tyres, brakes, aerodynamics and weight, against hand calculations. */
import { Quaternion, Vector3 } from 'three'
import { describe, expect, test } from 'vitest'
import { createGarage, type Garage } from '../src/garage/garage'
import {
  controls,
  createDriveSession,
  STEP,
  stockSetup,
  stockValues,
  testingGround,
  type ControlId,
  type DriveSession,
  type HeldControls,
  type NumberControl,
  type Setup,
  type Snapshot,
} from '../src/simulation/driveSession'
import { accelerate, driveUntil, none, now, record, step } from './driving'
import { AIR_DENSITY, G } from './handCalculations'

const longGround = {
  ...testingGround,
  straight: { ...testingGround.straight, minZ: -1000, maxZ: 20_000 },
}

type Changes = Partial<Record<ControlId, number | 'FWD' | 'RWD' | 'AWD'>>

const set = (garage: Garage, changes: Changes) => {
  for (const [id, shown] of Object.entries(changes)) garage.set(id as ControlId, shown)
}

/** A drive with the Garage connected to it, as in the app. */
async function open(changes: Changes = {}) {
  const garage = createGarage()
  set(garage, changes)
  const session = await createDriveSession(garage.setup(), longGround)
  garage.connect(session)
  return { garage, session }
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length

/**
 * The mass that a force at the road has to speed up or slow down in a gear: the
 * Sedan, its four wheels and, through the gearing, the engine.
 */
function movedMass(setup: Setup, gear: number, driving: boolean) {
  const { mass, wheelInertia, wheelRadius, engineInertia, drivetrainLoss } = setup
  const ratio = setup.gearRatios[gear - 1]! * setup.finalDrive
  const efficiency = 1 - drivetrainLoss[setup.drivetrain]
  // Losses oppose: they take from what the engine gives and add to what it holds back.
  const engine = engineInertia * ratio ** 2 * (driving ? efficiency : 1 / efficiency)
  return mass + (4 * wheelInertia + engine) / wheelRadius ** 2
}

/** The force at the road from the engine's torque in a gear, in N. */
function enginePush(setup: Setup, { gear, engineTorque }: Snapshot) {
  const efficiency = 1 - setup.drivetrainLoss[setup.drivetrain]
  const ratio = setup.gearRatios[gear - 1]! * setup.finalDrive
  const losses = engineTorque > 0 ? efficiency : 1 / efficiency
  return (engineTorque * ratio * losses) / setup.wheelRadius
}

const drag = (setup: Setup, speed: number) => 0.5 * AIR_DENSITY * setup.dragArea * speed ** 2
const rolling = (setup: Setup) => setup.rollingResistance * setup.mass * G

/** The gain in speed over each step of a run, as an acceleration. */
const accelerations = (run: Snapshot[]) =>
  run.slice(1).map((s, i) => (s.forwardSpeed - run[i]!.forwardSpeed) / STEP)

/** Up to a speed in the Automatic, then holding the gear it got to. */
async function at(speed: number, changes: Changes = {}) {
  const opened = await open(changes)
  driveUntil(opened.session, accelerate, (s) => s.forwardSpeed >= speed && !s.shifting)
  step(opened.session, { ...accelerate, switchMode: true })
  return opened
}

/** Each new control with the spec's group, unit, Stock value and limits. */
const SPEC: [ControlId, string, string, number, number, number][] = [
  ['peakGrip', 'Tyres', '', 1, 0.6, 1.2],
  ['brakeTorque', 'Brakes', '%', 100, 50, 200],
  ['brakeFrontShare', 'Brakes', '%', 70, 40, 90],
  ['dragCoefficient', 'Aerodynamics', '', 0.3, 0.2, 0.5],
  ['mass', 'Weight', 'kg', 1500, 900, 2500],
  ['frontWeightShare', 'Weight', '%', 52, 35, 65],
]

const numberControl = (id: ControlId) =>
  controls.find((control) => control.id === id) as NumberControl

describe('the controls', () => {
  test('of the tyres, brakes, aerodynamics and weight come last, in order', () => {
    expect(controls.slice(-6).map((control) => control.id)).toEqual(SPEC.map(([id]) => id))
  })

  test.each(SPEC)('%s is in %s: %s', (id, group, unit, stock, min, max) => {
    const control = numberControl(id)
    expect([control.group, control.unit, control.min, control.max]).toEqual([
      group,
      unit,
      min,
      max,
    ])
    const garage = createGarage()
    const shown = () => control.show(Number(garage.state().values[id]))
    expect(shown()).toBeCloseTo(stock, 9)
    for (const [wanted, got] of [[min - 1000, min], [max + 1000, max]] as const) {
      garage.set(id, wanted)
      expect(shown()).toBeCloseTo(got, 9)
    }
    // Typing the stock value, or going Back to stock, gives the Stock setup exactly.
    garage.set(id, stock)
    expect(garage.setup()).toStrictEqual({ ...stockSetup })
    garage.set(id, min)
    expect(garage.setup()).not.toEqual(stockSetup)
    garage.backToStock([id])
    expect(garage.state().values).toStrictEqual({ ...stockValues })
    expect(garage.setup()).toStrictEqual({ ...stockSetup })
  })

  test('the drag coefficient changes the drag area on a fixed frontal area', () => {
    const garage = createGarage()
    garage.set('dragCoefficient', 0.45)
    expect(garage.setup().dragArea).toBeCloseTo(0.45 * (0.65 / 0.3), 12)
  })
})

/**
 * The most sideways acceleration coasting down from 19 m/s with the left key held,
 * as the steering lock is slowly wound on past what the tyres can follow. It is
 * what the path turns by, over half a second.
 */
async function mostCornering(grip: number, adjusted: boolean) {
  const { garage, session } = await open(adjusted ? {} : { peakGrip: grip })
  driveUntil(session, accelerate, (s) => s.forwardSpeed >= 19)
  set(garage, { peakGrip: grip })
  const window = 0.5 / STEP
  const sideways: number[] = []
  let velocity = now(session).groundVelocity
  let most = 0
  for (let i = 0; i < 7 / STEP; i++) {
    const lock = ((2 + (i * STEP * 18) / 7) * Math.PI) / 180
    session.adjust({ ...garage.setup(), maxSteerAngle: lock })
    const next = step(session, { ...none, steerLeft: true }).groundVelocity
    const across = velocity.z * (next.x - velocity.x) - velocity.x * (next.z - velocity.z)
    sideways.push(across / Math.hypot(velocity.x, velocity.z) / STEP)
    velocity = next
    if (sideways.length > window) sideways.shift()
    if (sideways.length === window) most = Math.max(most, mean(sideways))
  }
  return most
}

/** The way the nose points over the ground. */
const heading = ({ orientation: { x, y, z, w } }: Snapshot) =>
  new Vector3(0, 0, 1).applyQuaternion(new Quaternion(x, y, z, w)).setY(0).normalize()

test.each([false, true])(
  'the most sideways acceleration rises in proportion to grip (changed under way: %s)',
  async (adjusted) => {
    for (const grip of [0.6, 1, 1.2]) {
      // The front tyres give out first, at 93% of Peak grip sideways.
      const expected = stockSetup.frontCorneringGrip * grip * G
      const measured = await mostCornering(grip, adjusted)
      expect(Math.abs(measured / expected - 1)).toBeLessThan(0.05)
    }
  },
)

/** The mean force of the brakes at the road over a run with the pedal fully down. */
function brakeForce(setup: Setup, run: Snapshot[]) {
  return mean(
    accelerations(run).map((gained, i) => {
      const s = run[i + 1]!
      const slowing = movedMass(setup, s.gear, false) * -gained
      return slowing - drag(setup, s.forwardSpeed) - rolling(setup) + enginePush(setup, s)
    }),
  )
}

const brake = { ...none, brake: true }

test('below Peak grip the braking force is the brake torque ÷ wheel radius', async () => {
  const forces: number[] = []
  for (const force of [50, 75, 100]) {
    const { garage, session } = await at(30, { brakeTorque: force })
    record(session, brake, 0.4)
    const measured = brakeForce(garage.setup(), record(session, brake, 0.4))
    const expected = (stockSetup.brakeTorque * force) / 100 / stockSetup.wheelRadius
    expect(Math.abs(measured / expected - 1)).toBeLessThan(0.02)
    forces.push(measured)
  }
  expect(forces[2]! / forces[0]!).toBeCloseTo(2, 1)
})

test('raising the brake force while braking raises the braking force at once', async () => {
  const { garage, session } = await at(30, { brakeTorque: 50 })
  record(session, brake, 0.4)
  const before = brakeForce(garage.setup(), record(session, brake, 0.3))
  set(garage, { brakeTorque: 100 })
  record(session, brake, 0.2)
  const after = brakeForce(garage.setup(), record(session, brake, 0.3))
  expect(Math.abs(after / before / 2 - 1)).toBeLessThan(0.03)
})

/** The wheels that have stopped turning at speed. */
const locked = ({ wheels }: Snapshot) => wheels.map((wheel) => wheel.spinSpeed === 0)

// At 1 g the front wheels carry 52% + 0.5 m ÷ 2.8 m, about 70% of the weight.
test.each([
  [85, [true, true, false, false]],
  [50, [false, false, true, true]],
])('a front share of %d% locks one axle and not the other', async (share, expected) => {
  const { session } = await at(30, { brakeFrontShare: share })
  const run = record(session, brake, 1.2)
  const first = run.find((s) => locked(s).includes(true))!
  expect(locked(first)).toEqual(expected)
  expect(locked(run.at(-1)!)).toEqual(expected)
})

test('moving the brake share while braking moves the lock to the other axle', async () => {
  const { garage, session } = await at(40, { brakeFrontShare: 85 })
  expect(locked(record(session, brake, 0.8).at(-1)!)).toEqual([true, true, false, false])
  set(garage, { brakeFrontShare: 50 })
  expect(locked(record(session, brake, 0.5).at(-1)!)).toEqual([false, false, true, true])
})

test('air resistance at the same speed rises in proportion to the drag coefficient', async () => {
  for (const coefficient of [0.2, 0.3, 0.5]) {
    const { garage, session } = await at(40)
    set(garage, { dragCoefficient: coefficient })
    record(session, none, 0.5)
    const setup = garage.setup()
    const run = record(session, none, 0.5)
    const measured = mean(
      accelerations(run).map((gained, i) => {
        const s = run[i + 1]!
        const slowing = movedMass(setup, s.gear, false) * -gained
        return slowing - rolling(setup) + enginePush(setup, s)
      }),
    )
    const speed = mean(run.map((s) => s.forwardSpeed))
    // 0.65 m² at 0.30, on a frontal area that stays.
    const expected = 0.5 * AIR_DENSITY * ((coefficient / 0.3) * 0.65) * speed ** 2
    expect(Math.abs(measured / expected - 1)).toBeLessThan(0.02)
  }
})

/** Measured and hand-calculated acceleration in 2nd at full throttle. */
function pulling(session: DriveSession, setup: Setup) {
  const run = record(session, accelerate, 0.5)
  const expected = accelerations(run).map((_, i) => {
    const s = run[i + 1]!
    const force = enginePush(setup, s) - drag(setup, s.forwardSpeed) - rolling(setup)
    return force / movedMass(setup, s.gear, true)
  })
  expect(run.every((s) => s.gear === 2 && !s.shifting)).toBe(true)
  return { measured: mean(accelerations(run)), expected: mean(expected) }
}

async function inSecond(changes: Changes = {}) {
  const opened = await open(changes)
  step(opened.session, { ...none, switchMode: true })
  step(opened.session, { ...none, shiftUp: true })
  // Long enough for the clutch to have closed at any mass.
  record(opened.session, accelerate, 6)
  return opened
}

test('the engine accelerates a heavier Sedan less, wheels and engine included', async () => {
  let lighter = Infinity
  for (const mass of [900, 1500, 2500]) {
    const { garage, session } = await inSecond({ mass })
    const { measured, expected } = pulling(session, garage.setup())
    expect(Math.abs(measured / expected - 1)).toBeLessThan(0.02)
    expect(measured).toBeLessThan(lighter)
    lighter = measured
  }
})

test('a change of mass under way changes the acceleration to match', async () => {
  const { garage, session } = await inSecond({ mass: 2000 })
  set(garage, { mass: 1000 })
  record(session, accelerate, 0.3)
  const { measured, expected } = pulling(session, garage.setup())
  expect(Math.abs(measured / expected - 1)).toBeLessThan(0.02)
})

const frontLoad = ({ wheels }: Snapshot) => wheels[0]!.load + wheels[1]!.load
const allLoad = ({ wheels }: Snapshot) => wheels.reduce((sum, wheel) => sum + wheel.load, 0)

function expectAtRest(snapshot: Snapshot, mass: number, share: number) {
  // 2 N allows for Rapier's 32-bit positions under stiff springs.
  expect(Math.abs(frontLoad(snapshot) - (mass * G * share) / 100)).toBeLessThan(2)
  expect(Math.abs(allLoad(snapshot) - mass * G)).toBeLessThan(4)
  expect(Math.abs(snapshot.position.y - stockSetup.cgHeight)).toBeLessThan(2e-4)
}

test.each([
  [900, 35],
  [2500, 65],
  [1500, 40],
])('at rest, %d kg with %d% front loads the wheels so', async (mass, share) => {
  const fresh = await open({ mass, frontWeightShare: share })
  expectAtRest(record(fresh.session, none, 3).at(-1)!, mass, share)

  const adjusted = await open()
  record(adjusted.session, none, 1)
  set(adjusted.garage, { mass, frontWeightShare: share })
  // The very next step already has the new loads.
  const next = step(adjusted.session, none)
  expectAtRest(next, mass, share)
  expectAtRest(record(adjusted.session, none, 3).at(-1)!, mass, share)
})

/** Where each wheel's centre is in the world. */
const wheelPlaces = ({ position, orientation: { x, y, z, w }, wheels }: Snapshot) =>
  wheels.map(({ centre }) =>
    new Vector3(centre.x, centre.y, centre.z)
      .applyQuaternion(new Quaternion(x, y, z, w))
      .add(position),
  )

/** Two drives that have been the same, the first of which is then adjusted for one step. */
async function beside(changes: Changes, held: HeldControls, seconds: number) {
  const [adjusted, twin] = [await open(), await open()]
  for (const { session } of [adjusted, twin]) {
    driveUntil(session, accelerate, (s) => s.forwardSpeed >= 15)
    record(session, held, seconds)
  }
  const before = now(twin.session)
  expect(now(adjusted.session)).toEqual(before)
  set(adjusted.garage, changes)
  return {
    before,
    after: step(adjusted.session, held),
    same: step(twin.session, held),
    session: adjusted.session,
  }
}

test.each([900, 2500])('a change to %d kg at speed keeps velocity and height', async (mass) => {
  const { before, after, session } = await beside({ mass }, accelerate, 1)
  expect(before.forwardSpeed).toBeGreaterThan(15)
  expect(Math.abs(after.forwardSpeed - before.forwardSpeed)).toBeLessThan(0.1)
  expect(Math.abs(after.position.y - before.position.y)).toBeLessThan(5e-4)
  expect(after.position.z - before.position.z).toBeCloseTo(before.forwardSpeed * STEP, 3)
  // Unchanged springs for the new load would settle 1 to 3 cm off.
  const settled = record(session, none, 3).at(-1)!
  expect(Math.abs(settled.position.y - stockSetup.cgHeight)).toBeLessThan(2e-3)
})

const cornering = { ...accelerate, steerLeft: true }

test.each<[number, string, HeldControls, number]>([
  [35, 'driving straight', accelerate, 1],
  [65, 'driving straight', accelerate, 1],
  [35, 'mid-corner', cornering, 1.5],
  [65, 'mid-corner', cornering, 1.5],
])(
  'moving to %d% front while %s leaves each wheel in place and at its ground speed',
  async (share, _name, held, seconds) => {
    const { before, after, same } = await beside({ frontWeightShare: share }, held, seconds)
    // The centre of gravity has moved along the car by wheelbase × change of share.
    const moved = stockSetup.wheelbase * (share / 100 - 0.52)
    const along = new Vector3()
      .subVectors(after.position, same.position)
      .dot(heading(same))
    expect(along).toBeCloseTo(moved, 2)
    const [was, is, would] = [before, after, same].map(wheelPlaces)
    for (let i = 0; i < 4; i++) {
      expect(is![i]!.distanceTo(would![i]!)).toBeLessThan(2e-3)
      // Against 0.2 m/s or more out if the velocity didn't go with the turn.
      const speed = new Vector3().subVectors(is![i]!, was![i]!).divideScalar(STEP)
      const unmoved = new Vector3().subVectors(would![i]!, was![i]!).divideScalar(STEP)
      expect(speed.distanceTo(unmoved)).toBeLessThan(0.05)
    }
    if (held === cornering) {
      // It was turning hard enough for that to tell.
      expect(heading(before).angleTo(heading(same)) / STEP).toBeGreaterThan(0.4)
    }
  },
)

test('values that do nothing at the moment leave the drive identical', async () => {
  const changes: Changes = { mass: 1100, frontWeightShare: 40 }
  const [adjusted, left] = [await open(changes), await open(changes)]
  for (let i = 0; i < 8 / STEP; i++) {
    const held = i < 5 / STEP ? accelerate : cornering
    if (i % 60 === 0) {
      // The brakes aren't touched, so their values have no effect.
      set(adjusted.garage, { brakeTorque: i % 120 ? 200 : 50, brakeFrontShare: i % 120 ? 40 : 90 })
      adjusted.session.adjust(adjusted.garage.setup())
    }
    expect(step(adjusted.session, held)).toEqual(step(left.session, held))
  }
})

const everything: Changes = {
  peakGrip: 1.2,
  brakeTorque: 150,
  brakeFrontShare: 60,
  dragCoefficient: 0.45,
  mass: 1100,
  frontWeightShare: 40,
}

test('after Reset the drive equals a fresh drive with these values', async () => {
  const [used, fresh] = [await open(), await open(everything)]
  record(used.session, accelerate, 3)
  set(used.garage, everything)
  record(used.session, accelerate, 1)
  step(used.session, { ...none, reset: true })
  expect(now(used.session)).toEqual(now(fresh.session))
  for (const held of [accelerate, cornering, brake]) {
    for (let i = 0; i < 2 / STEP; i++) {
      expect(step(used.session, held)).toEqual(step(fresh.session, held))
    }
  }
})

/** Changes fall on sixths of a second, which all three frame rates share. */
async function atFrameRate(framesPerSecond: number) {
  const { garage, session } = await open()
  const changes: Record<number, Changes> = {
    12: { mass: 900 },
    18: { frontWeightShare: 65 },
    24: { mass: 2500, frontWeightShare: 35 },
  }
  let frame = session.advance(0, none)
  const sixths: Snapshot[] = []
  for (let i = 0; i < 36; i++) {
    set(garage, changes[i] ?? {})
    for (let j = 0; j < framesPerSecond / 6; j++) {
      frame = session.advance(1 / framesPerSecond, i < 20 ? accelerate : cornering)
    }
    sixths.push(frame.current)
  }
  return sixths
}

test('changes of mass and weight give the same drive at 30, 60 and 144 fps', async () => {
  const slow = await atFrameRate(30)
  expect(await atFrameRate(60)).toEqual(slow)
  expect(await atFrameRate(144)).toEqual(slow)
})

/** Pulls away, turns both ways and brakes, and stays finite and upright throughout. */
function expectStable(session: DriveSession) {
  const phases: [HeldControls, number][] = [
    [accelerate, 3],
    [cornering, 1.5],
    [{ ...accelerate, steerRight: true }, 1.5],
    [{ ...brake, steerLeft: true }, 2],
  ]
  for (const [held, seconds] of phases) {
    for (const s of record(session, held, seconds)) {
      const { x, y, z, w } = s.orientation
      const up = new Vector3(0, 1, 0).applyQuaternion(new Quaternion(x, y, z, w))
      const numbers = [s.position.x, s.position.y, s.position.z, s.forwardSpeed, s.engineSpeed]
      for (const n of [...numbers, ...s.wheels.map((wheel) => wheel.load)]) {
        expect(Number.isFinite(n)).toBe(true)
      }
      expect(up.y).toBeGreaterThan(0.9)
    }
  }
}

test.each(SPEC.flatMap(([id, , , , min, max]) => [[id, min], [id, max]] as const))(
  'with %s at %d the Sedan stays upright',
  async (id, limit) => {
    expectStable((await open({ [id]: limit })).session)
  },
)

const strong: Changes = {
  displacement: 4,
  boostPressure: 2,
  engineSpeedLimit: 9000,
  peakGrip: 1.2,
  brakeTorque: 200,
  dragCoefficient: 0.2,
}

test.each<Changes>([
  { mass: 900, frontWeightShare: 35, drivetrain: 'RWD' },
  { mass: 900, frontWeightShare: 65, drivetrain: 'FWD' },
  { mass: 2500, frontWeightShare: 35, drivetrain: 'AWD', differentialLock: 100 },
  { mass: 2500, frontWeightShare: 65, drivetrain: 'RWD', brakeFrontShare: 40 },
])('a strong mix stays upright, from the start and adjusted under way: %o', async (mix) => {
  expectStable((await open({ ...strong, ...mix })).session)
  const under = await open()
  record(under.session, accelerate, 3)
  set(under.garage, { ...strong, ...mix })
  expectStable(under.session)
})

// The hardest on the Sedan of all that was tried: the most grip, engine and boost,
// with the weight well back. With much more grip these roll over.
test.each([
  [2500, 24, 0.6],
  [2500, 32, 0.5],
  [1800, 32, 0.6],
  [1800, 40, 0.7],
])(
  'at %d kg, steering from side to side at %d m/s every %d s doesn’t roll the Sedan',
  async (mass, speed, half) => {
    const grip = numberControl('peakGrip').max
    const { session } = await open({
      displacement: 4,
      boostPressure: 2,
      peakGrip: grip,
      mass,
      frontWeightShare: 35,
    })
    driveUntil(session, accelerate, (s) => s.forwardSpeed >= speed)
    let least = 1
    for (let i = 0; i < 6 / STEP; i++) {
      const left = Math.floor((i * STEP) / half) % 2 === 0
      const { x, z } = step(session, { ...none, steerLeft: left, steerRight: !left }).orientation
      // How far up the roof still points: 1 is level.
      least = Math.min(least, 1 - 2 * (x * x + z * z))
    }
    expect(least).toBeGreaterThan(0.9)
  },
)
