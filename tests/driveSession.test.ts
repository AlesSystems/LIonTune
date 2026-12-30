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

const G = 9.80665
const AIR_DENSITY = 1.225
const HUNDRED = 100 / 3.6

const none: HeldControls = {
  accelerate: false,
  brake: false,
  steerLeft: false,
  steerRight: false,
  handbrake: false,
  reset: false,
}
const accelerate: HeldControls = { ...none, accelerate: true }
const brake: HeldControls = { ...none, brake: true }
const reset: HeldControls = { ...none, reset: true }
const left: HeldControls = { ...none, steerLeft: true }
const right: HeldControls = { ...none, steerRight: true }
const degrees = (angle: number) => (angle * Math.PI) / 180

/** The Testing ground with a longer Straight both ways, for long drives. */
const longGround = {
  ...testingGround,
  straight: { ...testingGround.straight, minZ: -1000, maxZ: 20_000 },
}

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

const rpm = (value: number) => (value * Math.PI) / 30

/** Full-throttle torque in N·m at an engine speed, from the setup's curve. */
function fullTorque({ torqueCurve, displacement }: Setup, speed: number) {
  let torque = torqueCurve[0]!.torque
  for (let i = 1; i < torqueCurve.length; i++) {
    const [from, to] = [torqueCurve[i - 1]!, torqueCurve[i]!]
    if (speed <= from.speed) break
    const along = Math.min(1, (speed - from.speed) / (to.speed - from.speed))
    torque = from.torque + along * (to.torque - from.torque)
  }
  return torque * displacement
}

/**
 * 0 to 100 km/h for a point mass with no tyre slip: the pedal comes up over
 * 0.2 s and the engine follows it, the clutch slips with the engine at the
 * launch speed until the road speed catches up, and each change up, 100 RPM
 * short of the limit, coasts for the shift time.
 */
function pointMassToHundred(values: Setup) {
  const h = 0.0005
  const { wheelRadius: r, engineInertia, idleSpeed, launchSpeed } = values
  const efficiency = 1 - values.drivetrainLoss
  const rolling = values.mass + (4 * values.wheelInertia) / r ** 2
  let [time, speed, throttle, engine, gear, coasting] = [0, 0, 0, idleSpeed, 0, 0]
  while (speed < HUNDRED) {
    time += h
    throttle += ((Math.min(1, time / 0.2) - throttle) * h) / values.throttleResponse
    const ratio = values.gearRatios[gear]! * values.finalDrive
    const road = (speed / r) * ratio
    if (coasting > 0) {
      coasting -= h
      speed -= (resistance(values, speed) / rolling) * h
      continue
    }
    if (road >= values.engineSpeedLimit - rpm(100)) {
      gear += 1
      coasting = values.shiftTime
      continue
    }
    const braking =
      (values.engineBraking * values.displacement * Math.max(0, engine - idleSpeed)) /
      (values.engineSpeedLimit - idleSpeed)
    const torque = throttle * fullTorque(values, engine) - (1 - throttle) * braking
    if (gear === 0 && road < engine - 1e-6) {
      // Slipping: the clutch passes on what the engine doesn't need to reach
      // or hold its speed.
      const floor = Math.max(road, idleSpeed + throttle * (launchSpeed - idleSpeed))
      const clutch = Math.max(0, torque + (engineInertia * (engine - floor)) / h)
      engine += ((torque - clutch) / engineInertia) * h
      const force = (clutch * ratio * efficiency) / r
      speed = Math.max(0, speed + ((force - resistance(values, speed)) / rolling) * h)
    } else {
      // Closed: the engine's inertia is felt through the gearing.
      const mass = rolling + (efficiency * engineInertia * ratio ** 2) / r ** 2
      speed += (((torque * ratio * efficiency) / r - resistance(values, speed)) / mass) * h
      engine = (speed / r) * ratio
    }
  }
  return time
}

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

test('0 to 100 km/h matches a point mass with wheels, engine and two shifts', async () => {
  const expected = pointMassToHundred(setup) // about 12 s
  expect(expected).toBeGreaterThan(11.5)
  expect(expected).toBeLessThan(12.5)

  // The estimate has no tyre slip, which wastes 1 to 2 % of the wheel power.
  const measured = await secondsToHundred(setup)
  expect(measured).toBeGreaterThan(expected)
  expect(measured).toBeLessThan(expected * 1.03)
})

test('a larger engine shortens 0 to 100 km/h and more mass lengthens it', async () => {
  const stock = await secondsToHundred(setup)
  expect(
    await secondsToHundred({ ...setup, displacement: setup.displacement * 1.2 }),
  ).toBeLessThan(stock)
  expect(await secondsToHundred({ ...setup, mass: setup.mass * 1.2 })).toBeGreaterThan(stock)
})

test('top speed is in 5th, where drive power equals drag and rolling losses', async () => {
  const overall = setup.gearRatios[4]! * setup.finalDrive
  const engineSpeed = (speed: number) => (speed / setup.wheelRadius) * overall
  const force = (speed: number) =>
    (fullTorque(setup, engineSpeed(speed)) * overall * (1 - setup.drivetrainLoss)) /
    setup.wheelRadius
  let low = 30
  let high = 80
  while (high - low > 0.001) {
    const speed = (low + high) / 2
    if (resistance(setup, speed) < force(speed)) low = speed
    else high = speed
  }
  expect(low * 3.6).toBeGreaterThan(199)
  expect(low * 3.6).toBeLessThan(203)

  // Three minutes is about 9 km.
  const session = await createDriveSession(setup, longGround)
  const fastest = drive(session, accelerate, 180)
  expect(fastest.gear).toBe(5)
  // Tyre slip at top speed loses about 0.5 %, and after three minutes the
  // Sedan is still a few hundredths of a m/s short.
  expect(fastest.forwardSpeed).toBeGreaterThan(low * 0.99)
  expect(fastest.forwardSpeed).toBeLessThan(low)
  // About 5,800 RPM.
  expect(Math.abs(fastest.engineSpeed - engineSpeed(low))).toBeLessThan(rpm(60))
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
    if (sixth < 12) return accelerate
    if (sixth < 18) return { ...accelerate, steerLeft: true }
    if (sixth < 24) return right
    if (sixth < 30) return { ...left, handbrake: true }
    if (sixth < 54) return { ...brake, steerRight: true }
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
  const session = await createDriveSession(setup, longGround)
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
  const session = await createDriveSession(setup, longGround)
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

/** The heading in radians from +Z, positive towards +X. */
const yaw = ({ orientation: q }: Snapshot) =>
  Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y))

const turned = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from))

/** Radius of the circle through three points on the ground, in m. */
function radius(a: Snapshot, b: Snapshot, c: Snapshot) {
  const [p, q, r] = [a.position, b.position, c.position]
  const side = (m: typeof p, n: typeof p) => Math.hypot(n.x - m.x, n.z - m.z)
  const doubleArea = Math.abs((q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x))
  return (side(p, q) * side(q, r) * side(r, p)) / (2 * doubleArea)
}

/** Drives up to a speed in a straight line. */
async function at(speed: number, values: Setup = setup) {
  const session = await createDriveSession(values)
  driveUntil(session, accelerate, (s) => s.forwardSpeed >= speed)
  return session
}

/** The held keys, with the accelerate key tapped to keep to a speed. */
const cruise = (speed: number, held: HeldControls, snapshot: Snapshot) => ({
  ...held,
  accelerate: snapshot.forwardSpeed < speed,
})

/**
 * Holds a speed and a left turn until it settles, then measures one second of
 * it. A smaller lock makes a steady corner possible with on or off keys.
 */
async function steadyCorner(speed: number, lock: number, values: Setup = setup) {
  const session = await at(speed, { ...values, maxSteerAngle: degrees(lock) })
  let snapshot = session.advance(0, none).current
  const samples: Snapshot[] = []
  for (let i = 0; i < 6 / STEP; i++) {
    snapshot = step(session, cruise(speed, left, snapshot))
    if (i >= 5 / STEP - 1) samples.push(snapshot)
  }
  const [first, middle, last] = [samples[0]!, samples[samples.length >> 1]!, samples.at(-1)!]
  const seconds = last.time - first.time
  const travelled = samples
    .slice(1)
    .reduce((sum, s, i) => {
      const before = samples[i]!.position
      return sum + Math.hypot(s.position.x - before.x, s.position.z - before.z)
    }, 0)
  const meanSpeed = travelled / seconds
  const mean = (read: (s: Snapshot) => number) =>
    samples.reduce((sum, s) => sum + read(s), 0) / samples.length
  return {
    snapshot: last,
    radius: radius(first, middle, last),
    speed: meanSpeed,
    yawRate: turned(yaw(first), yaw(last)) / seconds,
    mean,
  }
}

test('steering left turns the Sedan to +X, and right mirrors it', async () => {
  const [toLeft, toRight] = [await createDriveSession(), await createDriveSession()]
  drive(toLeft, accelerate, 2)
  drive(toRight, accelerate, 2)
  const a = drive(toLeft, { ...left, accelerate: true }, 1.5)
  const b = drive(toRight, { ...right, accelerate: true }, 1.5)

  expect(a.position.x).toBeGreaterThan(1)
  expect(yaw(a)).toBeGreaterThan(0.3)
  // Each front wheel points at one turning centre on the rear axle's line, so
  // their cotangents differ by track ÷ wheelbase.
  const [inner, outer, ...rear] = a.wheels.map((w) => w.steerAngle)
  expect(1 / Math.tan(outer!) - 1 / Math.tan(inner!)).toBeCloseTo(
    setup.trackWidth / setup.wheelbase,
  )
  expect((1 / Math.tan(outer!) + 1 / Math.tan(inner!)) / 2).toBeCloseTo(
    1 / Math.tan(setup.maxSteerAngle),
  )
  expect(rear).toEqual([0, 0])
  // A centimetre, for rounding in Rapier's 32-bit state.
  expect(Math.abs(a.position.x + b.position.x)).toBeLessThan(0.01)
  expect(Math.abs(a.position.z - b.position.z)).toBeLessThan(0.01)
  expect(Math.abs(yaw(a) + yaw(b))).toBeLessThan(0.002)
})

test('steering ramps in and out, and both keys together cancel', async () => {
  const session = await createDriveSession()
  // The angle midway between the front wheels.
  const angle = (s: Snapshot) =>
    Math.atan(2 / (1 / Math.tan(s.wheels[0]!.steerAngle) + 1 / Math.tan(s.wheels[1]!.steerAngle)) || 0)
  const early = angle(drive(session, left, 0.1))
  expect(early).toBeGreaterThan(0)
  expect(early).toBeLessThan(setup.maxSteerAngle / 2)
  expect(angle(drive(session, left, 0.5))).toBeCloseTo(setup.maxSteerAngle, 12)
  expect(angle(drive(session, { ...left, steerRight: true }, 0.5))).toBeCloseTo(0, 12)
})

test('at low speed the Sedan turns on a radius of wheelbase ÷ tan(steer angle)', async () => {
  const session = await createDriveSession()
  let snapshot = session.advance(0, none).current
  for (let i = 0; i < 12 / STEP; i++) snapshot = step(session, cruise(1.5, left, snapshot))

  // The rear wheels hardly slip sideways, so the middle of the rear axle circles
  // at the radius of the geometry.
  const rearAxle = setup.wheelbase * setup.frontWeightShare
  const centreOfRearAxle = (s: Snapshot) => ({
    ...s,
    position: {
      x: s.position.x - rearAxle * Math.sin(yaw(s)),
      y: s.position.y,
      z: s.position.z - rearAxle * Math.cos(yaw(s)),
    },
  })
  const samples = [snapshot]
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 1 / STEP; j++) snapshot = step(session, cruise(1.5, left, snapshot))
    samples.push(snapshot)
  }
  const [a, b, c] = samples.map(centreOfRearAxle)
  const expected = setup.wheelbase / Math.tan(setup.maxSteerAngle) // about 4.48 m
  // The tyres need a little slip even at walking pace.
  expect(Math.abs(radius(a!, b!, c!) - expected)).toBeLessThan(expected * 0.05)
})

test('in a steady corner sideways acceleration is speed² ÷ radius and loads move across', async () => {
  const corner = await steadyCorner(15, 6, { ...setup, engineBraking: 0 })
  const centripetal = corner.speed ** 2 / corner.radius
  // The turning of the body against the radius of the path.
  expect(Math.abs(corner.speed * corner.yawRate - centripetal)).toBeLessThan(centripetal * 0.01)
  // A hard corner, not a gentle one.
  expect(centripetal).toBeGreaterThan(0.6 * setup.peakGrip * G)

  // Half the difference between the sides is the turning moment about the
  // contacts ÷ track. Leaning by φ also carries the centre of gravity h·φ
  // further out, so the moment is mass × height × (acceleration + g·φ).
  const transfer = corner.mean(
    (s) => (s.wheels[1]!.load + s.wheels[3]!.load - s.wheels[0]!.load - s.wheels[2]!.load) / 2,
  )
  const { x, y, z, w } = corner.snapshot.orientation
  const lean = Math.asin(2 * (x * y + w * z))
  const expected =
    (setup.mass * corner.snapshot.position.y * (centripetal + G * lean)) / setup.trackWidth
  expect(lean).toBeGreaterThan(degrees(1))
  expect(lean).toBeLessThan(degrees(5))
  expect(Math.abs(transfer - expected)).toBeLessThan(expected * 0.03)

  // Mild understeer: the front tyres run at more slip than the rear.
  const slipAngle = (i: number) => Math.abs(corner.snapshot.wheels[i]!.slipAngle)
  expect(slipAngle(0) + slipAngle(1)).toBeGreaterThan(slipAngle(2) + slipAngle(3))
})

test.each([
  [20, 8],
  [25, 8],
  [8, 32],
])('at the limit (%i m/s, %i° lock) sideways acceleration stays within Peak grip', async (speed, lock) => {
  const corner = await steadyCorner(speed, lock)
  const centripetal = corner.speed ** 2 / corner.radius
  expect(centripetal).toBeLessThan(setup.peakGrip * G)
  expect(centripetal).toBeGreaterThan(0.6 * setup.peakGrip * G)
  // Leaning, but all four wheels stay on the ground.
  for (const wheel of corner.snapshot.wheels) expect(wheel.load).toBeGreaterThan(0)
})

test('braking in a corner leaves less cornering force than cornering alone', async () => {
  /** Sideways acceleration as the Sedan passes 12 m/s. */
  async function sideways(from: number, held: HeldControls) {
    const session = await at(from, { ...setup, maxSteerAngle: degrees(6) })
    let snapshot = session.advance(0, none).current
    for (let i = 0; i < 2 / STEP; i++) snapshot = step(session, cruise(from, left, snapshot))
    const samples: Snapshot[] = []
    for (let i = 0; i < 4 / STEP && samples.length < 25; i++) {
      snapshot = step(session, held.brake ? held : cruise(from, held, snapshot))
      if (snapshot.forwardSpeed < 12.5) samples.push(snapshot)
    }
    const [a, b, c] = [samples[0]!, samples[12]!, samples[24]!]
    return b.forwardSpeed ** 2 / radius(a, b, c)
  }

  const alone = await sideways(12, left)
  const braking = await sideways(16, { ...left, brake: true })
  expect(braking).toBeLessThan(alone * 0.7)
})

test('the handbrake locks the rear wheels and turns the Sedan further', async () => {
  async function corner(handbrake: boolean) {
    const session = await at(15)
    let snapshot = session.advance(0, none).current
    const start = yaw(snapshot)
    let total = 0
    for (let i = 0; i < 1.5 / STEP; i++) {
      const before = yaw(snapshot)
      snapshot = step(session, { ...left, handbrake })
      total += turned(before, yaw(snapshot))
    }
    return { session, snapshot, total: total - start }
  }

  const without = await corner(false)
  const withIt = await corner(true)
  const [frontLeft, frontRight, rearLeft, rearRight] = withIt.snapshot.wheels
  for (const wheel of [rearLeft!, rearRight!]) expect(wheel.spinSpeed).toBe(0)
  for (const wheel of [frontLeft!, frontRight!]) expect(Math.abs(wheel.slip)).toBeLessThan(0.2)
  expect(withIt.total).toBeGreaterThan(without.total * 1.5)

  // Held on, it brings the spin to rest, and the Sedan stays there.
  const stopped = drive(withIt.session, { ...none, handbrake: true }, 8)
  const later = drive(withIt.session, none, 5)
  expect(Math.hypot(later.position.x - stopped.position.x, later.position.z - stopped.position.z))
    .toBeLessThan(0.01)
})

test('the handbrake does not touch the front wheels', async () => {
  const session = await at(15)
  const { wheels } = drive(session, { ...none, handbrake: true }, 0.5)
  expect(wheels[0]!.spinSpeed).toBeGreaterThan(0)
  expect(Math.abs(wheels[0]!.slip)).toBeLessThan(0.01)
  expect(wheels[2]!.slip).toBe(-1)
})

test.each([false, true])('parked at full lock it stays still (handbrake %s)', async (handbrake) => {
  const session = await createDriveSession()
  const rested = drive(session, { ...left, handbrake }, 10)
  expect(Math.hypot(rested.position.x, rested.position.z)).toBeLessThan(1e-4)
  expect(Math.abs(yaw(rested))).toBeLessThan(1e-5)
  for (const wheel of rested.wheels) expect(Math.abs(wheel.spinSpeed)).toBeLessThan(1e-5)
})

test.each([
  'trackWidth',
  'pitchGyration',
  'yawGyration',
  'rollGyration',
  'maxSteerAngle',
  'peakSlipAngle',
  'frontCorneringGrip',
  'handbrakeTorque',
] as const)('%s changes how the Sedan drives', async (field) => {
  async function after(values: Setup) {
    const session = await at(10, values)
    drive(session, left, 1)
    return drive(session, { ...left, handbrake: true }, 0.5)
  }
  // Less handbrake than locks the wheels, so that its torque can be seen.
  const base = { ...setup, handbrakeTorque: 1000 }
  expect(await after({ ...base, [field]: base[field] * 0.8 })).not.toEqual(await after(base))
})

/** m/s over the ground between two snapshots one step apart. */
const groundSpeed = (from: Snapshot, to: Snapshot) =>
  Math.hypot(to.position.x - from.position.x, to.position.z - from.position.z) / STEP

test.each([18, 20, 25])(
  'after a handbrake turn from %i m/s the brake key stops the Sedan before reversing',
  async (speed) => {
    const session = await at(speed)
    let snapshot = drive(session, { ...left, handbrake: true }, 1.75)
    // It has spun and is sliding, partly backwards, well above reverse drive's push.
    expect(snapshot.forwardSpeed).toBeLessThan(-1)
    let speedBefore = Infinity
    let stopped = false
    for (let i = 0; i < 6 / STEP && !stopped; i++) {
      const next = step(session, brake)
      const now = groundSpeed(snapshot, next)
      if (i === 0) expect(now).toBeGreaterThan(5)
      // Slowing all the way; the margin allows for the body settling.
      expect(now).toBeLessThan(speedBefore + 0.05)
      stopped = now < 0.1
      speedBefore = now
      snapshot = next
    }
    expect(stopped).toBe(true)
    expect(drive(session, brake, 2).forwardSpeed).toBeLessThan(-3)
  },
)

test('after a tap on accelerate the brake key still brakes a fast backwards roll', async () => {
  const session = await at(25)
  driveUntil(
    session,
    { ...left, handbrake: true },
    (s) => s.forwardSpeed < -setup.reverseTopSpeed - 2,
  )
  const tapped = drive(session, accelerate, 0.1)
  expect(tapped.forwardSpeed).toBeLessThan(-setup.reverseTopSpeed)
  const braked = drive(session, brake, 0.75)
  // Drag and rolling resistance alone would take off well under 1 m/s.
  expect(braked.forwardSpeed).toBeGreaterThan(tapped.forwardSpeed + 3)
})

/** Spins the Sedan with the handbrake until it slides backwards fast. */
async function spun() {
  const session = await at(25)
  const snapshot = driveUntil(
    session,
    { ...left, handbrake: true },
    (s) => s.forwardSpeed < -8,
  )
  return { session, snapshot }
}

test('in a backwards slide accelerate drives the rear wheels and the Sedan out of it', async () => {
  const { session, snapshot: sliding } = await spun()
  expect(sliding.reverseEngaged).toBe(false)
  let snapshot = sliding
  let drivenBackwards = 0
  for (let i = 0; i < 8 / STEP; i++) {
    snapshot = step(session, accelerate)
    expect(snapshot.reverseEngaged).toBe(false)
    // A braked front wheel would turn slower than the ground passes.
    for (const wheel of snapshot.wheels.slice(0, 2)) {
      expect(Math.abs(wheel.slip)).toBeLessThan(0.05)
    }
    // After half a second the locked rear wheels have rolled up again, so what
    // slip is left is the drive pushing them forwards against the slide.
    if (i < 0.5 / STEP || snapshot.forwardSpeed > -2) continue
    for (const wheel of snapshot.wheels.slice(2)) expect(wheel.slip).toBeGreaterThan(0.005)
    drivenBackwards += 1
  }
  expect(drivenBackwards).toBeGreaterThan(0.25 / STEP)
  for (const wheel of snapshot.wheels.slice(2)) expect(wheel.spinSpeed).toBeGreaterThan(0)
  expect(snapshot.forwardSpeed).toBeGreaterThan(5)
})

test('reverse stays engaged through a tap on accelerate, which brakes', async () => {
  const session = await createDriveSession(setup, longGround)
  const reversing = drive(session, brake, 4)
  expect(reversing.reverseEngaged).toBe(true)
  expect(drive(session, none, 0.5).reverseEngaged).toBe(true)

  const tapped = drive(session, accelerate, 0.3)
  expect(tapped.reverseEngaged).toBe(true)
  for (const wheel of tapped.wheels) expect(wheel.spinSpeed).toBeLessThanOrEqual(0)
  for (const wheel of tapped.wheels.slice(0, 2)) expect(wheel.slip).toBeGreaterThan(0.01)
  // The brake key carries on backwards rather than braking.
  const resumed = drive(session, brake, 2)
  expect(resumed.forwardSpeed).toBeLessThan(tapped.forwardSpeed)

  expect(drive(session, accelerate, 4).reverseEngaged).toBe(false)
})

test('the ground velocity is the change of position over time, also in a spin', async () => {
  const session = await at(25)
  let snapshot = session.advance(0, none).current
  for (let i = 0; i < 2 / STEP; i++) {
    const next = step(session, { ...left, handbrake: true })
    const x = (next.position.x - snapshot.position.x) / STEP
    const z = (next.position.z - snapshot.position.z) / STEP
    // 0.05 m/s allows for rounding in Rapier's 32-bit positions.
    expect(Math.abs(next.groundVelocity.x - x)).toBeLessThan(0.05)
    expect(Math.abs(next.groundVelocity.z - z)).toBeLessThan(0.05)
    expect(next.groundVelocity.y).toBe(0)
    snapshot = next
  }
})

test('the handbrake locks both rear wheels against full drive', async () => {
  const session = await at(15)
  const { wheels } = drive(session, { ...accelerate, handbrake: true }, 0.5)
  for (const wheel of [wheels[2]!, wheels[3]!]) expect(wheel.spinSpeed).toBe(0)
})

test.each([12, 20, 30])(
  'braking from %i m/s with steering held never turns the nose away from that side',
  async (speed) => {
    for (const [held, side] of [[left, 1], [right, -1]] as const) {
      const session = await at(speed)
      let snapshot = session.advance(0, none).current
      const start = snapshot
      let heading = 0
      let leastHeading = 0
      let now = speed
      while (now > 0.3) {
        const next = step(session, { ...held, brake: true })
        heading += side * turned(yaw(snapshot), yaw(next))
        leastHeading = Math.min(leastHeading, heading)
        now = groundSpeed(snapshot, next)
        snapshot = next
      }
      // Half a degree and 5 cm allow for the body settling on its springs.
      expect(leastHeading).toBeGreaterThan(-degrees(0.5))
      expect(heading).toBeGreaterThan(0)
      expect(side * (snapshot.position.x - start.position.x)).toBeGreaterThan(-0.05)
    }
  },
)

test('a locked wheel pushes against its slide, whichever way it points', async () => {
  // Brakes far stronger than the tyres lock all four wheels.
  const session = await at(25, { ...setup, brakeTorque: 100_000 })
  drive(session, { ...left, handbrake: true }, 1)
  // The front wheels stay at full lock, well away from the direction of travel.
  const held = { ...left, brake: true }
  drive(session, held, 0.3)

  /** The snapshot, and its velocity over the ground over the next step. */
  const motion = () => {
    const snapshot = session.advance(0, held).current
    const next = step(session, held)
    for (const wheel of next.wheels) expect(wheel.spinSpeed).toBe(0)
    const x = (next.position.x - snapshot.position.x) / STEP
    const z = (next.position.z - snapshot.position.z) / STEP
    return { snapshot: next, x, z }
  }
  const from = motion()
  drive(session, held, 0.05)
  const middle = motion()
  drive(session, held, 0.05)
  const to = motion()

  const seconds = to.snapshot.time - from.snapshot.time
  const [ax, az] = [(to.x - from.x) / seconds, (to.z - from.z) / seconds]
  const { x, z, snapshot } = middle
  const speed = Math.hypot(x, z)
  const heading = yaw(snapshot)
  // It is sliding well across the way the Sedan points.
  expect(Math.abs(turned(heading, Math.atan2(x, z)))).toBeGreaterThan(degrees(20))

  const drag = (0.5 * AIR_DENSITY * setup.dragArea * speed ** 2) / setup.mass
  // The tyre curve at a locked wheel's slip, and far beyond it.
  const curve = (sigma: number) =>
    Math.sin(setup.tyreShape * Math.atan(Math.tan(Math.PI / (2 * setup.tyreShape)) * sigma))
  const grip = (-(ax * x + az * z) / speed - drag) / (setup.peakGrip * G)
  expect(grip).toBeGreaterThan(curve(Infinity))
  expect(grip).toBeLessThan(curve(1 / setup.peakSlipRatio) + setup.rollingResistance)

  // The Sedan is turning, so each patch slides its own way, and the loaded
  // front counts for more. Across the Sedan's travel, the pushes against those
  // slides must add up to its acceleration.
  const yawRate = turned(yaw(from.snapshot), yaw(to.snapshot)) / seconds
  const locked = curve(1 / setup.peakSlipRatio)
  const expected = snapshot.wheels.reduce((sum, { centre, load }) => {
    const rx = centre.x * Math.cos(heading) + centre.z * Math.sin(heading)
    const rz = centre.z * Math.cos(heading) - centre.x * Math.sin(heading)
    const [vx, vz] = [x + yawRate * rz, z - yawRate * rx]
    const push = (setup.peakGrip * locked * load) / Math.hypot(vx, vz)
    return sum - (push * (vx * z - vz * x)) / speed / setup.mass
  }, 0)
  const across = (ax * z - az * x) / speed
  expect(Math.abs(across - expected)).toBeLessThan(0.015 * G)
})

test.each([
  ['straight back', none],
  ['at full lock', left],
])('reversing %s, no wheel spins far past the reverse top speed', async (_, steering) => {
  const session = await createDriveSession()
  let snapshot = session.advance(0, none).current
  for (let i = 0; i < 12 / STEP; i++) {
    snapshot = step(session, { ...steering, brake: true })
    for (const wheel of snapshot.wheels.slice(2)) {
      expect(-wheel.spinSpeed * setup.wheelRadius).toBeLessThan(setup.reverseTopSpeed + 0.1)
    }
  }
  // At full lock the outer wheel reaches the top speed, so the Sedan is slower.
  const least = setup.reverseTopSpeed * (steering.steerLeft ? 0.75 : 0.98)
  expect(-snapshot.forwardSpeed).toBeGreaterThan(least)
})
