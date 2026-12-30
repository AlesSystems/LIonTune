import { describe, expect, test } from 'vitest'
import {
  createDriveSession,
  STEP,
  stockSetup as setup,
  type DriveSession,
  type HeldControls,
  type Setup,
  type Snapshot,
} from '../src/simulation/driveSession'

const G = 9.80665
const AIR_DENSITY = 1.225
const HUNDRED = 100 / 3.6

const none: HeldControls = { accelerate: false, brake: false, reset: false }
const accelerate: HeldControls = { ...none, accelerate: true }
const brake: HeldControls = { ...none, brake: true }
const reset: HeldControls = { ...none, reset: true }

/** One step per call, so every step can be looked at. */
const step = (session: DriveSession, held: HeldControls) => session.advance(STEP, held).current

function drive(session: DriveSession, held: HeldControls, seconds: number): Snapshot {
  let snapshot = session.advance(0, held).current
  for (let i = 0; i < Math.round(seconds / STEP); i++) snapshot = step(session, held)
  return snapshot
}

function driveUntil(
  session: DriveSession,
  held: HeldControls,
  done: (snapshot: Snapshot) => boolean,
): Snapshot {
  for (let i = 0; i < 300 / STEP; i++) {
    const snapshot = step(session, held)
    if (done(snapshot)) return snapshot
  }
  throw new Error('the Sedan never got there')
}

/** Aerodynamic drag plus rolling resistance on flat ground, in N. */
const resistance = (values: Setup, speed: number) =>
  0.5 * AIR_DENSITY * values.dragArea * speed ** 2 + values.rollingResistance * values.mass * G

const wheelPower = (values: Setup) => values.enginePower * (1 - values.drivetrainLoss)

async function secondsToHundred(values: Setup) {
  const session = await createDriveSession(values)
  return driveUntil(session, accelerate, (s) => s.forwardSpeed >= HUNDRED).time
}

test('at rest each wheel carries its share of the weight and nothing moves', async () => {
  const session = await createDriveSession()
  const start = session.advance(0, none).current
  const rested = drive(session, none, 10)

  const front = (setup.mass * G * setup.frontWeightShare) / 2 // about 3,825 N
  const rear = (setup.mass * G * (1 - setup.frontWeightShare)) / 2 // about 3,530 N
  for (const snapshot of [start, rested]) {
    // 1 N allows for Rapier's 32-bit positions under stiff springs.
    const loads = snapshot.wheels.map((wheel) => wheel.load)
    for (const [i, expected] of [front, front, rear, rear].entries()) {
      expect(Math.abs(loads[i]! - expected)).toBeLessThan(1)
    }
  }
  // A tenth of a millimetre in ten seconds is below anything on screen.
  expect(Math.hypot(rested.position.x, rested.position.z)).toBeLessThan(1e-4)
  expect(Math.abs(rested.position.y - setup.cgHeight)).toBeLessThan(1e-4)
  expect(Math.abs(rested.forwardSpeed)).toBeLessThan(1e-5)
  for (const wheel of rested.wheels) expect(Math.abs(wheel.spinSpeed)).toBeLessThan(1e-5)
})

test('0 to 100 km/h matches a point mass with the wheels spun up', async () => {
  // Spinning the wheels up is like extra mass, and the pedal's 0.2 s ramp
  // costs about half of that time.
  const mass = setup.mass + (4 * setup.wheelInertia) / setup.wheelRadius ** 2
  let speed = 0
  let expected = 0.1
  const h = 0.001
  while (speed < HUNDRED) {
    const force = Math.min(setup.driveForceCap, wheelPower(setup) / speed)
    speed += ((force - resistance(setup, speed)) / mass) * h
    expected += h
  }

  // The estimate has no tyre slip, which wastes 1 to 2 % of the wheel power.
  const measured = await secondsToHundred(setup)
  expect(measured).toBeGreaterThan(expected)
  expect(measured).toBeLessThan(expected * 1.03)
})

test('more power shortens 0 to 100 km/h and more mass lengthens it', async () => {
  const stock = await secondsToHundred(setup)
  expect(await secondsToHundred({ ...setup, enginePower: setup.enginePower * 1.2 })).toBeLessThan(
    stock,
  )
  expect(await secondsToHundred({ ...setup, mass: setup.mass * 1.2 })).toBeGreaterThan(stock)
})

test('top speed is where wheel power equals drag and rolling losses', async () => {
  let low = 0
  let high = 200
  while (high - low > 0.001) {
    const speed = (low + high) / 2
    if (resistance(setup, speed) * speed < wheelPower(setup)) low = speed
    else high = speed
  }

  const session = await createDriveSession()
  const { forwardSpeed } = drive(session, accelerate, 180)
  // Tyre slip at top speed loses about 0.5 %, and after three minutes the
  // Sedan is still a few hundredths of a m/s short.
  expect(forwardSpeed).toBeGreaterThan(low * 0.99)
  expect(forwardSpeed).toBeLessThan(low)
})

test('full braking from 100 km/h stops in 40 to 45 m without locking a wheel', async () => {
  const session = await createDriveSession()
  const braked = driveUntil(session, accelerate, (s) => s.forwardSpeed >= HUNDRED)
  let snapshot = braked
  let worstSlip = 0
  while (snapshot.forwardSpeed > 0.1) {
    snapshot = step(session, brake)
    // Slip means little once the Sedan is all but stopped.
    if (snapshot.forwardSpeed < 1) continue
    for (const wheel of snapshot.wheels) {
      expect(wheel.spinSpeed).toBeGreaterThan(0)
      worstSlip = Math.min(worstSlip, wheel.slip)
    }
  }

  const distance = snapshot.position.z - braked.position.z
  expect(distance).toBeGreaterThan(40)
  expect(distance).toBeLessThan(45)
  // Near the slip of Peak grip, and not past it.
  expect(worstSlip).toBeLessThan(-0.05)
  expect(worstSlip).toBeGreaterThan(-setup.peakSlipRatio)
})

test.each([20, 30, 50, 100, 150])(
  'braking straight from full throttle at %i km/h keeps every wheel within Peak grip',
  async (kmh) => {
    const session = await createDriveSession()
    let snapshot = driveUntil(session, accelerate, (s) => s.forwardSpeed >= kmh / 3.6)
    // Slip means little once the Sedan is all but stopped.
    while (snapshot.forwardSpeed > 1) {
      snapshot = step(session, brake)
      for (const wheel of snapshot.wheels) {
        expect(wheel.spinSpeed).toBeGreaterThan(0)
        expect(wheel.slip).toBeGreaterThan(-setup.peakSlipRatio)
      }
    }
  },
)

test('braking moves load to the front by mass × deceleration × height ÷ wheelbase', async () => {
  const session = await createDriveSession()
  driveUntil(session, accelerate, (s) => s.forwardSpeed >= HUNDRED)
  // Let the dive settle, then average over one swing of the springs.
  const before = drive(session, brake, 1)
  let frontLoad = 0
  let snapshot = before
  const steps = Math.round(0.6 / STEP)
  for (let i = 0; i < steps; i++) {
    snapshot = step(session, brake)
    frontLoad += (snapshot.wheels[0]!.load + snapshot.wheels[1]!.load) / steps
  }

  const deceleration = (before.forwardSpeed - snapshot.forwardSpeed) / (steps * STEP)
  const meanSpeed = (before.forwardSpeed + snapshot.forwardSpeed) / 2
  // Drag acts at the centre of gravity, so it slows without moving any load.
  const drag = 0.5 * AIR_DENSITY * setup.dragArea * meanSpeed ** 2
  const expected = ((setup.mass * deceleration - drag) * setup.cgHeight) / setup.wheelbase
  const gain = frontLoad - setup.mass * G * setup.frontWeightShare
  // Diving 1.1° also shifts the centre of gravity about 9 mm towards the
  // front wheels, about 2 % of the gain, which the formula leaves out.
  expect(Math.abs(gain - expected)).toBeLessThan(expected * 0.05)
})

describe('the same controls give the same drive', () => {
  /** Keys change on sixths of a second, which all three frame rates share. */
  const keys = (sixth: number): HeldControls => {
    if (sixth < 18) return accelerate
    if (sixth < 24) return none
    if (sixth < 54) return brake
    return accelerate
  }

  async function at(framesPerSecond: number) {
    const session = await createDriveSession()
    const sixths: Snapshot[] = []
    let frame = session.advance(0, none)
    for (let i = 0; i < 72; i++) {
      for (let j = 0; j < framesPerSecond / 6; j++) {
        frame = session.advance(1 / framesPerSecond, keys(i))
      }
      sixths.push(frame.current)
    }
    return sixths
  }

  test('at 30, 60 and 144 frames per second', async () => {
    const slow = await at(30)
    expect(slow.at(-1)!.step).toBe(12 / STEP)
    expect(await at(60)).toEqual(slow)
    expect(await at(144)).toEqual(slow)
  })

  test('in two identical sessions', async () => {
    expect(await at(60)).toEqual(await at(60))
  })
})

test('the brake key brakes, stops and then reverses', async () => {
  const session = await createDriveSession()
  drive(session, accelerate, 3)
  // The drive pedal takes a moment to come up.
  let snapshot = drive(session, brake, 0.25)
  let stopped = false
  for (let i = 0; i < 8 / STEP; i++) {
    const before = snapshot.forwardSpeed
    snapshot = step(session, brake)
    stopped ||= snapshot.forwardSpeed < 0.1
    // Once stopped it only ever goes backwards: no hunting around zero.
    if (stopped) expect(snapshot.forwardSpeed).toBeLessThan(0.1)
    if (!stopped) expect(snapshot.forwardSpeed).toBeLessThan(before + 1e-3)
  }
  expect(stopped).toBe(true)
  // Reverse has a low top speed.
  expect(snapshot.forwardSpeed).toBeLessThan(-setup.reverseTopSpeed + 1)
  expect(snapshot.forwardSpeed).toBeGreaterThan(-setup.reverseTopSpeed)
})

test('the accelerate key brakes while reversing, then drives forwards', async () => {
  const session = await createDriveSession()
  const reversing = drive(session, brake, 4)
  expect(reversing.forwardSpeed).toBeLessThan(-5)

  const braking = drive(session, accelerate, 0.5)
  expect(braking.forwardSpeed).toBeGreaterThan(reversing.forwardSpeed)
  expect(braking.forwardSpeed).toBeLessThan(0)
  // Braking, so the wheels turn slower than the ground passes.
  for (const wheel of braking.wheels) expect(wheel.slip).toBeGreaterThan(0)

  expect(drive(session, accelerate, 4).forwardSpeed).toBeGreaterThan(5)
})

test('a drive after Reset equals a drive in a fresh session', async () => {
  const used = await createDriveSession()
  drive(used, accelerate, 3)
  drive(used, brake, 5)
  const fresh = await createDriveSession()

  expect(step(used, reset)).toEqual(fresh.advance(0, none).current)
  for (const [held, seconds] of [[accelerate, 2], [brake, 4]] as const) {
    for (let i = 0; i < seconds / STEP; i++) {
      expect(step(used, held)).toEqual(step(fresh, held))
    }
  }
})

test('a long gap between calls is dropped', async () => {
  const session = await createDriveSession()
  const before = session.advance(0.2, accelerate).current
  expect(before.step).toBe(24)
  expect(session.advance(5, accelerate).current).toEqual(before)
  expect(session.advance(0.1, accelerate).current.step).toBe(36)
})

test('the frame gives the last two steps and the way between them', async () => {
  const session = await createDriveSession()
  const { previous, current, blend } = session.advance(2.5 * STEP, accelerate)
  expect([previous.step, current.step]).toEqual([1, 2])
  expect(blend).toBeCloseTo(0.5)
})
