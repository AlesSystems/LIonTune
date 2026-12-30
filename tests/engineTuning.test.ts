/** What each engine, turbo and ECU control does to a drive, set in the Garage model. */
import { describe, expect, test } from 'vitest'
import { createGarage } from '../src/garage/garage'
import {
  controls,
  createDriveSession,
  STEP,
  stockSetup,
  testingGround,
  type ControlId,
  type NumberControl,
  type Setup,
  type Snapshot,
} from '../src/simulation/driveSession'
import { accelerate, none, record, step } from './driving'
import { rpm } from './handCalculations'

const longGround = {
  ...testingGround,
  straight: { ...testingGround.straight, minZ: -1000, maxZ: 20_000 },
}

const tuned = (changes: Partial<Record<ControlId, number>>) => {
  const garage = createGarage()
  for (const [id, shown] of Object.entries(changes)) garage.set(id as ControlId, shown)
  return garage.setup()
}
const open = (changes: Partial<Record<ControlId, number>> = {}) =>
  createDriveSession(tuned(changes), longGround)

const revving = { ...accelerate, handbrake: true }

/** The stock engine at 2 L, in RPM and N·m, as the spec gives it. */
const STOCK_CURVE = [
  [1000, 120],
  [2000, 150],
  [3000, 165],
  [4000, 172],
  [5000, 166],
  [6000, 150.7],
  [6500, 135],
] as const

/** Its torque with the peak moved to `peak` RPM, at an engine speed in rad/s. */
function expectedTorque(speed: number, peak = 4000) {
  const at = (speed * 30) / Math.PI / (peak / 4000)
  if (at <= 1000) return 120
  const found = STOCK_CURVE.findIndex(([point]) => point >= at)
  const end = found < 0 ? STOCK_CURVE.length - 1 : found
  const [[fromAt, from], [toAt, to]] = [STOCK_CURVE[end - 1]!, STOCK_CURVE[end]!]
  return Math.max(0, from + ((to - from) * (at - fromAt)) / (toAt - fromAt))
}

/**
 * The snapshots of full throttle in which the engine pulls with all it has: the
 * pedal has been followed, and neither a shift nor the limiter cuts it.
 */
function pulling(run: Snapshot[]) {
  return run.flatMap((after, i) => {
    const before = run[i - 1]
    return before && after.time > 2 && !after.shifting && after.engineTorque > 0
      ? [{ speed: before.engineSpeed, torque: after.engineTorque, gear: after.gear }]
      : []
  })
}

test.each([1, 3, 4])('a %d L engine gives that share of the 2 L torque', async (displacement) => {
  const samples = pulling(record(await open({ displacement }), accelerate, 12))
  expect(samples.length).toBeGreaterThan(5 / STEP)
  for (const { speed, torque } of samples) {
    expect(torque).toBeCloseTo((expectedTorque(speed) * displacement) / 2, 2)
  }
})

test.each([2500, 5500])('the Torque curve moves the peak to %d RPM', async (peak) => {
  const samples = pulling(record(await open({ peakTorqueSpeed: peak }), accelerate, 15))
  expect(samples.length).toBeGreaterThan(5 / STEP)
  for (const { speed, torque } of samples) {
    expect(torque).toBeCloseTo(expectedTorque(speed, peak), 2)
    expect(torque).toBeLessThanOrEqual(172 + 1e-6)
  }
})

test('above the stock curve torque keeps falling', async () => {
  const run = record(await open({ engineSpeedLimit: 9000 }), revving, 4)
  const high = pulling(run).filter(({ speed }) => speed > rpm(6600))
  expect(high.length).toBeGreaterThan(0)
  for (const { speed, torque } of high) {
    // 15.7 N·m for every 500 RPM, as from 6,000 to 6,500.
    expect(torque).toBeCloseTo(135 - (15.7 * ((speed * 30) / Math.PI - 6500)) / 500, 2)
  }
})

test('torque never goes below zero, so the engine stops revving where it is gone', async () => {
  // Peak at 2,500: the last section runs from 3,750 to 4,062.5 RPM, so zero is at
  // 4,062.5 + 312.5 × 135 / 15.7 ≈ 6,750 RPM, well short of the limit.
  const run = record(await open({ peakTorqueSpeed: 2500, engineSpeedLimit: 9000 }), revving, 8)
  const zero = 4062.5 + (312.5 * 135) / 15.7
  for (const s of run.slice(1)) expect(s.engineTorque).toBeGreaterThanOrEqual(0)
  expect(run.at(-1)!.engineSpeed).toBeGreaterThan(rpm(zero - 100))
  expect(run.at(-1)!.engineSpeed).toBeLessThan(rpm(zero + 1))
})

/** The fastest the engine can push the Sedan in 1st: the rear wheels' top speed, in rad/s. */
async function topSpinInFirst(engineSpeedLimit: number) {
  const session = await open({ engineSpeedLimit })
  step(session, { ...none, switchMode: true })
  const run = record(session, accelerate, 8)
  expect(run.at(-1)!.gear).toBe(1)
  // Once the clutch has closed, after pulling away.
  return Math.max(...run.filter((s) => s.time > 2).map((s) => s.wheels[2]!.spinSpeed))
}

test('road speed at the RPM limit rises in proportion to the limit', async () => {
  const stock = await topSpinInFirst(6500)
  expect((await topSpinInFirst(8000)) / stock).toBeCloseTo(8000 / 6500, 2)
  expect((await topSpinInFirst(5000)) / stock).toBeCloseTo(5000 / 6500, 2)
})

/** Seconds from a standstill to 100 km/h. */
async function secondsToHundred(changes: Partial<Record<ControlId, number>>) {
  const run = record(await open(changes), accelerate, 16)
  return run.find((s) => s.forwardSpeed >= 100 / 3.6)!.time
}

test('a higher RPM limit helps far more with a late torque peak', async () => {
  const gain = async (peakTorqueSpeed: number) =>
    (await secondsToHundred({ peakTorqueSpeed })) -
    (await secondsToHundred({ peakTorqueSpeed, engineSpeedLimit: 9000 }))
  const [stock, late] = [await gain(4000), await gain(5500)]
  expect(late).toBeGreaterThan(1)
  expect(late).toBeGreaterThan(3 * stock)
})

test('1 bar of Boost doubles the engine torque once built', async () => {
  const samples = pulling(record(await open({ boostPressure: 1 }), accelerate, 12))
  const built = samples.slice(Math.round(5 / STEP))
  expect(built.length).toBeGreaterThan(3 / STEP)
  for (const { speed, torque } of built) expect(torque / expectedTorque(speed)).toBeCloseTo(2, 1)
})

test('more Turbo lag builds boost later', async () => {
  const halfBarAt = async (turboLag: number) =>
    record(await open({ boostPressure: 1, turboLag }), revving, 8).find((s) => s.boost >= 50_000)!
      .time
  expect(await halfBarAt(1.5)).toBeGreaterThan((await halfBarAt(0.1)) + 0.5)
})

test.each([0.05, 0.1, 0.6])(
  'with a Throttle response of %f s the engine covers 63 per cent of the way in that time',
  async (throttleResponse) => {
    const run = record(await open({ throttleResponse }), accelerate, 1)
    /** The pedal the engine's torque shows, between engine braking and full torque. */
    const followed = (i: number) => {
      const speed = run[i - 1]!.engineSpeed
      const braking = (56 * (speed - rpm(900))) / (rpm(6500) - rpm(900))
      return (run[i]!.engineTorque + braking) / (expectedTorque(speed) + braking)
    }
    // Input ramping takes 0.2 s to bring the pedal all the way down.
    const down = Math.round(0.2 / STEP)
    const later = down + Math.round(throttleResponse / STEP)
    const covered = 1 - (1 - followed(later)) / (1 - followed(down))
    expect(covered).toBeCloseTo(1 - Math.exp((-(later - down) * STEP) / throttleResponse), 6)
    expect(covered).toBeCloseTo(0.632, 3)
  },
)

test.each([30, 70])(
  'a Power delivery of %d per cent limits the torque in 1st, half as much in 2nd and no other',
  async (powerDelivery) => {
    const samples = pulling(record(await open({ powerDelivery }), accelerate, 30))
    const allowed = [powerDelivery / 100, (powerDelivery / 100 + 1) / 2, 1]
    for (const gear of [2, 3]) {
      const inGear = samples.filter((sample) => sample.gear === gear)
      expect(inGear.length).toBeGreaterThan(0)
      for (const { speed, torque } of inGear) {
        expect(torque / expectedTorque(speed)).toBeCloseTo(allowed[gear - 1]!, 4)
      }
    }
    // 1st, held in Manual well past the launch.
    const session = await open({ powerDelivery })
    step(session, { ...none, switchMode: true })
    const first = pulling(record(session, accelerate, 5))
    expect(first.length).toBeGreaterThan(1 / STEP)
    for (const { speed, torque, gear } of first) {
      expect(gear).toBe(1)
      expect(torque / expectedTorque(speed)).toBeCloseTo(allowed[0]!, 4)
    }
  },
)

/** The Sedan is still somewhere, and still on its wheels. */
function expectSound(s: Snapshot) {
  const { x, z } = s.orientation
  for (const value of [s.position.x, s.position.y, s.position.z, s.forwardSpeed, s.engineSpeed]) {
    expect(Number.isFinite(value)).toBe(true)
  }
  // The up axis of the body, upwards in the world.
  expect(1 - 2 * (x * x + z * z)).toBeGreaterThan(0.95)
}

/** Those of the engine, turbo and ECU. The others have their own tests. */
const engineControls = controls.filter(
  (control): control is NumberControl => ['Engine', 'Turbo', 'ECU'].includes(control.group),
)

const limits = (end: 'min' | 'max') =>
  Object.fromEntries(engineControls.map((control) => [control.id, control[end]]))

describe('at the limits the drive stays finite and the Sedan upright', () => {
  test.each<[string, Partial<Record<ControlId, number>>]>([
    ...engineControls.flatMap((control): [string, Partial<Record<ControlId, number>>][] => [
      [`${control.id} lowest`, { [control.id]: control.min }],
      [`${control.id} highest`, { [control.id]: control.max }],
    ]),
    ['all lowest', limits('min')],
    ['all highest', limits('max')],
  ])('%s', async (_name, changes) => {
    const session = await createDriveSession(tuned(changes))
    record(session, accelerate, 4).forEach(expectSound)
    record(session, { ...accelerate, steerLeft: true }, 2).forEach(expectSound)
  })
})

test('the Stock setup of the Garage is the one a drive starts with', () => {
  expect(createGarage().setup()).toEqual(stockSetup satisfies Setup)
})
