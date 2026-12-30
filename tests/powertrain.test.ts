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
import { fullTorque, resistance, rpm } from './handCalculations'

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
const brake: HeldControls = { ...none, brake: true }
const handbrake: HeldControls = { ...none, handbrake: true }
const revving: HeldControls = { ...accelerate, handbrake: true }

const longGround = {
  ...testingGround,
  straight: { ...testingGround.straight, minZ: -1000, maxZ: 20_000 },
}

const open = (values: Setup = setup) => createDriveSession(values, longGround)
const now = (session: DriveSession) => session.advance(0, none).current
const step = (session: DriveSession, held: HeldControls) => session.advance(STEP, held).current

/** Holds the keys for a time and returns every snapshot, the first being the one before. */
function record(session: DriveSession, held: HeldControls, seconds: number): Snapshot[] {
  const snapshots = [now(session)]
  for (let i = 0; i < Math.round(seconds / STEP); i++) snapshots.push(step(session, held))
  return snapshots
}

const drive = (session: DriveSession, held: HeldControls, seconds: number) =>
  record(session, held, seconds).at(-1)!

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

/** The snapshots either side of every change of gear. */
const changes = (snapshots: Snapshot[]) =>
  snapshots.flatMap((after, i) => {
    const before = snapshots[i - 1]
    return before && before.gear !== after.gear ? [{ before, after }] : []
  })

/** Turns of the engine for each turn of the rear wheels. */
const overall = (values: Setup, gear: number) =>
  (gear < 0 ? -values.reverseRatio : values.gearRatios[gear - 1]!) * values.finalDrive

/** The engine speed the rear wheels would turn the engine at. */
const wheelsEngineSpeed = (s: Snapshot, values: Setup = setup) =>
  ((s.wheels[2]!.spinSpeed + s.wheels[3]!.spinSpeed) / 2) * overall(values, s.gear)

/** The engine's resisting torque with the pedal released, in N·m. */
const engineBrakingTorque = (values: Setup, speed: number) =>
  (values.engineBraking * values.displacement * (speed - values.idleSpeed)) /
  (values.engineSpeedLimit - values.idleSpeed)

/** The Sedan's mass with the wheels spun up and no engine attached. */
const coastingMass = (values: Setup) =>
  values.mass + (4 * values.wheelInertia) / values.wheelRadius ** 2

/** m/s² over the steps of a recording. */
const acceleration = (snapshots: Snapshot[]) =>
  (snapshots.at(-1)!.forwardSpeed - snapshots[0]!.forwardSpeed) /
  ((snapshots.length - 1) * STEP)

async function secondsTo(speed: number, values: Setup) {
  return driveUntil(await open(values), accelerate, (s) => s.forwardSpeed >= speed).time
}

test('each gear reaches its road speed at the engine speed limit', async () => {
  // Little drag, so that 5th runs into the limit too.
  const slippery = { ...setup, dragArea: 0.2 }
  const atLimit = slippery.gearRatios.map(
    (_, i) => (setup.engineSpeedLimit / overall(setup, i + 1)) * setup.wheelRadius,
  )
  expect(atLimit.map((speed) => Math.round(speed * 3.6))).toEqual([51, 88, 132, 180, 226])

  const run = record(await open(slippery), accelerate, 90)
  const shifts = changes(run)
  expect(shifts.map(({ after }) => after.gear)).toEqual([2, 3, 4, 5])
  // Changing up 100 RPM short of the limit, so each gear's speed at the limit
  // is that much higher. The driven wheels slip a few percent.
  const reached = shifts.map(
    ({ before }) => (before.forwardSpeed * setup.engineSpeedLimit) / before.engineSpeed,
  )
  reached.push(Math.max(...run.map((s) => s.forwardSpeed)))
  for (const [i, speed] of reached.entries()) {
    expect(speed).toBeLessThan(atLimit[i]! * 1.002)
    expect(speed).toBeGreaterThan(atLimit[i]! * 0.95)
  }
  for (const { before } of shifts) {
    expect(before.engineSpeed).toBeGreaterThan(setup.engineSpeedLimit - rpm(105))
    expect(before.engineSpeed).toBeLessThan(setup.engineSpeedLimit - rpm(70))
  }
})

test('with the clutch closed the engine turns at wheel speed × ratio × final drive', async () => {
  const run = record(await open(), accelerate, 30)
  // Past the launch, during which the clutch slips to hold 2,500 RPM.
  const launching = run[Math.round(0.6 / STEP)]!
  expect(Math.abs(launching.engineSpeed - setup.launchSpeed)).toBeLessThan(rpm(50))
  expect(wheelsEngineSpeed(launching)).toBeLessThan(launching.engineSpeed / 2)
  const closed = run.filter((s) => s.time > 2 && !s.shifting)
  expect(new Set(closed.map((s) => s.gear))).toEqual(new Set([1, 2, 3, 4]))
  for (const s of closed) {
    expect(Math.abs(s.engineSpeed - wheelsEngineSpeed(s))).toBeLessThan(1e-5)
    expect(s.engineSpeedLimit).toBe(setup.engineSpeedLimit)
  }
})

/** The engine speed at which a gear stops pulling harder than the next. */
function crossing(values: Setup, gear: number) {
  const [ratio, next] = [values.gearRatios[gear - 1]!, values.gearRatios[gear]!]
  let low = rpm(3000)
  let high = values.engineSpeedLimit
  while (high - low > 1e-6) {
    const middle = (low + high) / 2
    if (fullTorque(values, middle) * ratio > fullTorque(values, (middle * next) / ratio) * next) {
      low = middle
    } else high = middle
  }
  return low
}

test('where the force curves cross below the limit, the Automatic changes up there', async () => {
  // A peaky engine with close ratios.
  const peaky: Setup = {
    ...setup,
    torqueCurve: [
      { speed: rpm(1000), torque: 60_000 },
      { speed: rpm(4000), torque: 100_000 },
      { speed: rpm(6500), torque: 40_000 },
    ],
    gearRatios: [3, 2.4, 1.95, 1.6, 1.35],
  }
  const session = await open(peaky)
  const shifts = changes(record(session, accelerate, 60))
  expect(shifts.length).toBeGreaterThanOrEqual(3)
  for (const { before } of shifts) {
    const expected = crossing(peaky, before.gear)
    expect(expected).toBeLessThan(setup.engineSpeedLimit - rpm(500))
    expect(wheelsEngineSpeed(before, peaky)).toBeGreaterThan(expected)
    // No further past it than the wheels gain in a step.
    expect(wheelsEngineSpeed(before, peaky)).toBeLessThan(expected + rpm(30))
  }
})

test('at full throttle it changes up four times and never back', async () => {
  const run = record(await open(), accelerate, 120)
  expect(changes(run).map(({ after }) => after.gear)).toEqual([2, 3, 4, 5])
})

// 12.7 and 14 m/s are either side of where 1st may be taken again and where it
// is left.
test.each([5, 12.7, 14, 20, 30])('tapping the accelerate key to keep %f m/s does not hunt', async (speed) => {
  const session = await open()
  let snapshot = driveUntil(session, accelerate, (s) => s.forwardSpeed >= speed)
  const run: Snapshot[] = []
  for (let i = 0; i < 20 / STEP; i++) {
    snapshot = step(session, { ...none, accelerate: snapshot.forwardSpeed < speed })
    if (i > 5 / STEP) run.push(snapshot)
  }
  expect(changes(run)).toEqual([])
})

/** Room to circle in. */
const field = {
  ...testingGround,
  straight: { minX: -500, maxX: 500, minZ: -500, maxZ: 500 },
}

test('at full lock and full throttle a spinning inside wheel does not make it hunt', async () => {
  const session = await createDriveSession(setup, field)
  const circling = record(session, { ...accelerate, steerLeft: true }, 25)
  expect(changes(circling).map(({ after }) => after.gear)).toEqual([2, 3])

  // Straightened out, the Sedan gains speed and gets a lower gear back.
  const away = record(session, accelerate, 4)
  expect(Math.min(...away.map((s) => s.gear))).toBeLessThan(3)
  expect(away.at(-1)!.forwardSpeed).toBeGreaterThan(circling.at(-1)!.forwardSpeed + 5)
})

/**
 * Steers around a circle with taps left and right, and returns every snapshot.
 * It steers left below the first share of the turning that the circle takes, and
 * right above the second.
 */
function circle(
  session: DriveSession,
  radius: number,
  seconds: number,
  pedal: (snapshot: Snapshot) => boolean,
  [least, most]: readonly [number, number] = [1, 1.15],
) {
  let snapshot = now(session)
  let yawRate = 0
  const run = [snapshot]
  for (let i = 0; i < seconds / STEP; i++) {
    // The rate of turning that the circle takes at this speed.
    const { x, z } = snapshot.groundVelocity
    const wanted = Math.max(3, Math.hypot(x, z)) / radius
    const next = step(session, {
      ...none,
      accelerate: pedal(snapshot),
      steerLeft: yawRate < wanted * least,
      steerRight: yawRate > wanted * most,
    })
    const [a, b] = [snapshot.orientation, next.orientation]
    // Twice the turn of the quaternion about the vertical, smoothed.
    yawRate = 0.9 * yawRate + (0.1 * 2 * (a.w * b.y - a.y * b.w)) / STEP
    snapshot = next
    run.push(snapshot)
  }
  return run
}

test.each([25, 33])('at full throttle on a circle of %i m it does not hunt', async (radius) => {
  const run = circle(await createDriveSession(setup, field), radius, 40, () => true)
  expect(changes(run).map(({ after }) => after.gear)).toEqual([2, 3])
})

// On the last the inside wheel makes it change up just short of the road speed
// at which 1st would do so without wheelspin.
test.each([
  [15, 9.2, 10.2, [1, 1.15]],
  [20, 10.8, 11.8, [1, 1.15]],
  [25, 12.2, 13.2, [1, 1.15]],
  [29, 12.1, 12.6, [0.9, 1.1]],
] as const)(
  'tapping accelerate on a circle of %i m to keep %f to %f m/s does not hunt',
  async (radius, slowest, fastest, steering) => {
    let pressed = true
    const pedal = ({ groundVelocity: { x, z } }: Snapshot) => {
      const speed = Math.hypot(x, z)
      if (speed > fastest) pressed = false
      else if (speed < slowest) pressed = true
      return pressed
    }
    const session = await createDriveSession(setup, field)
    const run = circle(session, radius, 30, pedal, steering)
    expect(changes(run.slice(Math.round(14 / STEP)))).toEqual([])
  },
)

test.each([0.003, 0.004])(
  'an engine of %f m³ that spins the wheels in 1st changes up without going back',
  async (displacement) => {
    const gears = changes(record(await open({ ...setup, displacement }), accelerate, 12)).map(
      ({ after }) => after.gear,
    )
    expect(gears.length).toBeGreaterThanOrEqual(2)
    expect(gears).toEqual([2, 3, 4, 5].slice(0, gears.length))
  },
)

test('pressing accelerate at low engine speed changes down by two gears', async () => {
  const session = await open()
  driveUntil(session, accelerate, (s) => s.forwardSpeed >= 40)
  const coasted = driveUntil(session, none, (s) => s.forwardSpeed <= 20)
  expect(coasted.gear).toBe(4)
  const kicked = record(session, accelerate, 0.9)
  expect(changes(kicked).map(({ after }) => after.gear)).toEqual([2])
})

// Speeds just under the one it changed up at, where the lower gear pulls a third
// to a half harder.
test.each([
  [28, 19, 2],
  [37, 28, 3],
])('at %i m/s, lifting off to %i and pressing accelerate again brings gear %i back', async (from, to, gear) => {
  const session = await open()
  driveUntil(session, accelerate, (s) => s.forwardSpeed >= from)
  const lifted = driveUntil(session, none, (s) => s.forwardSpeed <= to)
  expect(lifted.gear).toBe(gear + 1)
  expect(drive(session, accelerate, 0.5).gear).toBe(gear)
})

test.each([
  ['lifting off', none],
  ['braking', brake],
])('%s changes down only as the engine nears the bottom of its range', async (_, held) => {
  const session = await open()
  driveUntil(session, accelerate, (s) => s.forwardSpeed >= 40)
  // Until it stops: the brake key would then go on into reverse.
  const run = record(session, held, held.brake ? 5 : 120)
  const shifts = changes(run).filter(({ after }) => after.gear > 0)
  const gears = shifts.map(({ after }) => after.gear)
  expect(gears.at(-1)).toBe(1)
  expect(gears).toEqual([...gears].sort((a, b) => b - a))
  for (const { before } of shifts) {
    const fastest = Math.max(...before.wheels.map((w) => w.spinSpeed))
    const speed = fastest * overall(setup, before.gear)
    expect(speed).toBeLessThan(rpm(1400))
    expect(speed).toBeGreaterThan(rpm(1200))
  }
})

test.each([0.3, 0.6])('a change of gear takes %f s with no drive', async (shiftTime) => {
  const values = { ...setup, shiftTime }
  const session = await open(values)
  driveUntil(session, accelerate, (s) => s.gear === 3 && !s.shifting)
  const first = driveUntil(session, accelerate, (s) => s.shifting)
  // The new gear shows as soon as the change starts.
  expect(first.gear).toBe(4)
  const shift = [first]
  while (shift.at(-1)!.shifting) shift.push(step(session, accelerate))
  shift.pop()
  expect(shift.length).toBe(Math.round(shiftTime / STEP))
  for (const s of shift) expect(s.engineTorque).toBe(0)
  // The engine has been brought to the new gear's speed by the end.
  expect(Math.abs(shift.at(-1)!.engineSpeed - wheelsEngineSpeed(shift.at(-1)!))).toBeLessThan(rpm(20))

  // Without drive only drag and rolling resistance act, once the tyres have
  // given up their slip.
  const coasting = shift.slice(Math.round(0.08 / STEP))
  const expected =
    -resistance(setup, coasting[0]!.forwardSpeed) / coastingMass(setup)
  expect(Math.abs(acceleration(coasting) - expected)).toBeLessThan(-expected * 0.1)
  expect(step(session, accelerate).engineTorque).toBeGreaterThan(100)
})

test('a longer shift lengthens 0 to 100 km/h', async () => {
  const stock = await secondsTo(100 / 3.6, setup)
  const slow = await secondsTo(100 / 3.6, { ...setup, shiftTime: 0.6 })
  // Two changes, each 0.3 s longer.
  expect(Math.abs(slow - stock - 0.6)).toBeLessThan(0.1)
})

test('the engine never stalls and the wheels never turn it past its limit', async () => {
  const session = await open()
  const left = { ...none, steerLeft: true }
  const script: [HeldControls, number][] = [
    [accelerate, 5],
    [brake, 6], // to a stop and into reverse
    [accelerate, 4], // braking while backing, then forwards
    [{ ...left, accelerate: true }, 3],
    [{ ...left, handbrake: true }, 1.5],
    [accelerate, 1], // out of a backwards slide
    [brake, 0.2],
    [accelerate, 8],
    [handbrake, 4],
    [none, 5],
    [revving, 2],
    [accelerate, 2],
  ]
  for (const [held, seconds] of script) {
    for (const s of record(session, held, seconds)) {
      expect(s.engineSpeed).toBeGreaterThanOrEqual(setup.idleSpeed)
      expect(s.engineSpeed).toBeLessThanOrEqual(setup.engineSpeedLimit * 1.02)
    }
  }
})

test('the engine cuts at its limit until it has dropped a little', async () => {
  const run = record(await open(), revving, 3).filter((s) => s.time > 1)
  const speeds = run.map((s) => s.engineSpeed)
  expect(Math.max(...speeds)).toBeCloseTo(setup.engineSpeedLimit, 9)
  // 150 RPM, and at most one step more.
  expect(Math.min(...speeds)).toBeLessThan(setup.engineSpeedLimit - rpm(150))
  expect(Math.min(...speeds)).toBeGreaterThan(setup.engineSpeedLimit - rpm(200))
  expect(run.some((s) => s.engineTorque < 0)).toBe(true)
  expect(run.some((s) => s.engineTorque > 100)).toBe(true)
})

test('the handbrake opens the clutch, and releasing it drives again', async () => {
  const session = await open()
  driveUntil(session, accelerate, (s) => s.forwardSpeed >= 15)
  const held = drive(session, revving, 0.8)
  expect(held.engineSpeed).toBeGreaterThan(setup.engineSpeedLimit - rpm(200))
  for (const wheel of held.wheels.slice(2)) expect(wheel.spinSpeed).toBe(0)

  const released = record(session, accelerate, 2)
  const driving = released.at(-1)!
  for (const wheel of driving.wheels.slice(2)) expect(wheel.slip).toBeGreaterThan(0)
  expect(driving.forwardSpeed).toBeGreaterThan(
    released[Math.round(0.5 / STEP)]!.forwardSpeed + 2,
  )
})

test('lifting off while the clutch still slips gives no push', async () => {
  const session = await open()
  drive(session, accelerate, 0.3)
  const lifted = record(session, none, 0.4)
  // No more than the engine's own torque could give through 1st.
  let most = 0
  for (const s of lifted.slice(1)) {
    most +=
      (Math.max(0, s.engineTorque) * overall(setup, 1) * (1 - setup.drivetrainLoss.RWD) * STEP) /
      setup.wheelRadius /
      setup.mass
  }
  expect(lifted.at(-1)!.forwardSpeed - lifted[0]!.forwardSpeed).toBeLessThan(most + 0.02)
})

/** Lifts off at a speed in a gear and measures the slowing. */
async function liftedOff(gear: number, speed: number, values: Setup = setup) {
  const session = await open(values)
  // 2nd is reached on the way up. 4th is kept while coasting down from above.
  if (gear === 2) driveUntil(session, accelerate, (s) => s.forwardSpeed >= speed + 2)
  else {
    driveUntil(session, accelerate, (s) => s.forwardSpeed >= 38)
    driveUntil(session, none, (s) => s.forwardSpeed <= speed + 2)
  }
  // Until the engine has followed the pedal all the way down.
  drive(session, none, 1)
  const run = record(session, none, 0.5)
  for (const s of run) expect(s.gear).toBe(gear)
  return run
}

/** The hand calculation: engine braking through the gearing, plus resistance. */
function engineBrakingDeceleration(values: Setup, gear: number, speed: number) {
  const ratio = overall(values, gear)
  const r = values.wheelRadius
  // Losses add to the braking, and to the engine inertia the wheels spin down.
  const efficiency = 1 - values.drivetrainLoss.RWD
  const braking = engineBrakingTorque(values, (speed / r) * ratio)
  const force = (braking * ratio) / efficiency / r + resistance(values, speed)
  const mass = coastingMass(values) + (values.engineInertia * ratio ** 2) / efficiency / r ** 2
  return force / mass
}

test('lifting off slows the Sedan by the engine braking through the gearing', async () => {
  const measured: number[] = []
  for (const gear of [2, 4]) {
    const run = await liftedOff(gear, 19)
    const middle = run[run.length >> 1]!
    const slowing = -acceleration(run)
    const expected = engineBrakingDeceleration(setup, gear, middle.forwardSpeed)
    // 5 % for the slip of the rear tyres and the body settling.
    expect(Math.abs(slowing - expected)).toBeLessThan(expected * 0.05)
    expect(middle.engineTorque).toBeCloseTo(
      -engineBrakingTorque(setup, run[(run.length >> 1) - 1]!.engineSpeed),
      1,
    )
    measured.push(slowing)
  }
  expect(measured[0]).toBeGreaterThan(measured[1]! * 1.5)

  const harder = await liftedOff(2, 19, { ...setup, engineBraking: setup.engineBraking * 2 })
  expect(-acceleration(harder)).toBeGreaterThan(measured[0]! * 1.3)
})

test.each([0.002, 0.003])('engine torque follows a displacement of %f m³', async (displacement) => {
  const values = { ...setup, displacement }
  const run = record(await open(values), accelerate, 8)
  for (let i = Math.round(2 / STEP); i < run.length; i++) {
    if (run[i]!.shifting) continue
    expect(run[i]!.engineTorque).toBeCloseTo(fullTorque(values, run[i - 1]!.engineSpeed), 2)
  }
})

/** The acceleration around a speed in 3rd, and the hand calculation of it. */
async function inThird(values: Setup, speed: number) {
  const session = await open(values)
  driveUntil(session, accelerate, (s) => s.gear === 3 && s.forwardSpeed >= speed - 0.25)
  const run = record(session, accelerate, 0.25)
  for (const s of run) expect([s.gear, s.shifting]).toEqual([3, false])
  const middle = run[run.length >> 1]!.forwardSpeed
  const ratio = overall(values, 3)
  const r = values.wheelRadius
  const efficiency = 1 - values.drivetrainLoss.RWD
  const force = (fullTorque(values, (middle / r) * ratio) * ratio * efficiency) / r
  const mass = coastingMass(values) + (efficiency * values.engineInertia * ratio ** 2) / r ** 2
  return { measured: acceleration(run), expected: (force - resistance(values, middle)) / mass }
}

test.each([
  ['finalDrive', { finalDrive: setup.finalDrive * 1.2 }],
  ['gearRatios', { gearRatios: setup.gearRatios.map((ratio) => ratio * 1.2) }],
] as const)('%s raises the drive force and lowers the speed in gear', async (_, change) => {
  const shorter: Setup = { ...setup, ...change }
  const before = await inThird(setup, 26)
  const after = await inThird(shorter, 26)
  for (const { measured, expected } of [before, after]) {
    expect(Math.abs(measured - expected)).toBeLessThan(expected * 0.04)
  }
  expect(after.measured).toBeGreaterThan(before.measured * 1.1)

  const speeds = async (values: Setup) =>
    changes(record(await open(values), accelerate, 30)).map(({ before }) => before.forwardSpeed)
  const [stock, short] = [await speeds(setup), await speeds(shorter)]
  for (const i of [0, 1]) expect(Math.abs(short[i]! * 1.2 - stock[i]!)).toBeLessThan(stock[i]! * 0.015)
})

test.each([0.1, 0.4])('the engine follows the pedal with a time constant of %f s', async (tau) => {
  const run = record(await open({ ...setup, throttleResponse: tau }), revving, 0.3)
  // The pedal comes up over 0.2 s, and the engine follows it with a first-order
  // delay.
  const atTop = (0.2 - tau * (1 - Math.exp(-0.2 / tau))) / 0.2
  const expected = 1 - (1 - atTop) * Math.exp(-0.1 / tau)
  const [before, after] = run.slice(-2)
  const braking = engineBrakingTorque(setup, before!.engineSpeed)
  const followed =
    (after!.engineTorque + braking) / (fullTorque(setup, before!.engineSpeed) + braking)
  // The steps make it lead by up to half a step.
  expect(Math.abs(followed - expected)).toBeLessThan(0.03)
})

test.each([
  ['throttleResponse', 0.5],
  ['engineInertia', 0.3],
  ['launchSpeed', rpm(1500)],
] as const)('%s of %f lengthens 0 to 50 km/h', async (field, value) => {
  const stock = await secondsTo(50 / 3.6, setup)
  expect(await secondsTo(50 / 3.6, { ...setup, [field]: value })).toBeGreaterThan(stock + 0.02)
})

test('more engine inertia makes the engine rev up more slowly', async () => {
  const toLimit = async (engineInertia: number) =>
    driveUntil(await open({ ...setup, engineInertia }), revving, (s) => {
      return s.engineSpeed >= setup.engineSpeedLimit
    }).time
  expect(await toLimit(0.24)).toBeGreaterThan((await toLimit(0.12)) * 1.3)
})

test('the engine idles at its idle speed', async () => {
  const values = { ...setup, idleSpeed: rpm(1100) }
  const rested = drive(await open(values), none, 2)
  expect(rested.engineSpeed).toBe(values.idleSpeed)
  expect(rested.engineTorque).toBeCloseTo(0, 12)
  expect([rested.gear, rested.shifting]).toEqual([1, false])
})

test.each([1, 0.6])('power delivery of %f limits torque in 1st and 2nd', async (powerDelivery) => {
  const run = record(await open({ ...setup, powerDelivery }), accelerate, 70)
  const share = [powerDelivery, (powerDelivery + 1) / 2, 1, 1, 1]
  const gears = new Set<number>()
  for (let i = Math.round(2 / STEP); i < run.length; i++) {
    const s = run[i]!
    if (s.shifting) continue
    gears.add(s.gear)
    expect(s.engineTorque / fullTorque(setup, run[i - 1]!.engineSpeed)).toBeCloseTo(
      share[s.gear - 1]!,
      4,
    )
  }
  expect(gears).toEqual(new Set([1, 2, 3, 4, 5]))
})

test('very little power delivery changes up out of 1st as soon as the clutch closes', async () => {
  // At 30 % 2nd pulls harder than 1st at any speed.
  const [first] = changes(record(await open({ ...setup, powerDelivery: 0.3 }), accelerate, 10))
  expect(first!.after.gear).toBe(2)
  expect(wheelsEngineSpeed(first!.before)).toBeLessThan(setup.launchSpeed + rpm(30))
})

test('reverse has its own gear and ratio, and the accelerate key goes back to 1st', async () => {
  const session = await open()
  const reversing = drive(session, brake, 4)
  expect(reversing.gear).toBe(-1)
  expect(reversing.forwardSpeed).toBeLessThan(-6)
  expect(Math.abs(reversing.engineSpeed - wheelsEngineSpeed(reversing))).toBeLessThan(1e-5)
  const forwards = drive(session, accelerate, 4)
  expect(forwards.gear).toBeGreaterThan(0)
  expect(forwards.forwardSpeed).toBeGreaterThan(5)

  const shorter = drive(await open({ ...setup, reverseRatio: 2 }), brake, 2)
  const stock = drive(await open(), brake, 2)
  expect(-shorter.forwardSpeed).toBeLessThan(-stock.forwardSpeed)
})

test.each([1, 2, 3])('braking from full throttle high in gear %i keeps the engine on and locks no wheel', async (gear) => {
  const session = await open()
  let snapshot = driveUntil(
    session,
    accelerate,
    (s) => s.gear === gear && !s.shifting && s.engineSpeed >= rpm(6300),
  )
  let engaged = 0
  while (snapshot.forwardSpeed > 1) {
    snapshot = step(session, brake)
    for (const wheel of snapshot.wheels) {
      expect(wheel.spinSpeed).toBeGreaterThan(0)
      expect(wheel.slip).toBeGreaterThan(-setup.peakSlipRatio)
    }
    // Under 1,400 RPM it changes down, and near idle the clutch slips.
    if (snapshot.shifting || snapshot.engineSpeed < rpm(1400)) continue
    expect(Math.abs(snapshot.engineSpeed - wheelsEngineSpeed(snapshot))).toBeLessThan(1e-5)
    expect(snapshot.engineTorque).toBeLessThan(0)
    engaged += 1
  }
  expect(engaged).toBeGreaterThan(0.5 / STEP)
})

test('Reset in the middle of a change of gear gives a fresh drive', async () => {
  const used = await open()
  driveUntil(used, accelerate, (s) => s.gear === 2 && s.shifting)
  const fresh = await open()
  expect(step(used, { ...none, reset: true })).toEqual(now(fresh))
  for (let i = 0; i < 12 / STEP; i++) {
    expect(step(used, accelerate)).toEqual(step(fresh, accelerate))
  }
})

describe('the same controls give the same drive, changes of gear included', () => {
  /** Keys change on sixths of a second, which all three frame rates share. */
  const keys = (sixth: number): HeldControls => {
    if (sixth < 66) return accelerate
    if (sixth < 72) return none
    if (sixth < 108) return brake // to a stop and into reverse
    if (sixth < 132) return accelerate
    if (sixth < 138) return revving
    return accelerate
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
    expect(new Set(slow.map((s) => s.gear))).toEqual(new Set([-1, 1, 2, 3]))
    expect(await at(30)).toEqual(slow)
    expect(await at(60)).toEqual(slow)
    expect(await at(144)).toEqual(slow)
  })
})

test('changing the setup’s arrays after a drive is created does not change it', async () => {
  const values = {
    ...setup,
    gearRatios: [...setup.gearRatios],
    torqueCurve: setup.torqueCurve.map((point) => ({ ...point })),
  }
  const session = await open(values)
  values.gearRatios[0] = 1
  for (const point of values.torqueCurve) point.torque = 0
  // Reset builds the drive again from the session's own copy.
  step(session, { ...none, reset: true })
  expect(drive(session, accelerate, 3)).toEqual(drive(await open(), accelerate, 3))
})
