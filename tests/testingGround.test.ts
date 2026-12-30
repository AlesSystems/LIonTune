import { describe, expect, test } from 'vitest'
import {
  createDriveSession,
  distanceMarkers,
  STEP,
  testingGround,
  type DriveSession,
  type HeldControls,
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
const brake: HeldControls = { ...none, brake: true }
const left: HeldControls = { ...accelerate, steerLeft: true }
const right: HeldControls = { ...accelerate, steerRight: true }

/** How far outside both areas the centre of gravity may go, in m. */
const MARGIN = 2.5

const step = (session: DriveSession, held: HeldControls) => session.advance(STEP, held).current

/** The heading in radians from +Z, positive towards +X. */
const yaw = ({ orientation: q }: Snapshot) =>
  Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y))

/**
 * Holds the keys until a condition is met. Fails if a Reset happens on the way,
 * which shows as the step count starting again.
 */
function driveUntil(session: DriveSession, held: HeldControls, done: (s: Snapshot) => boolean) {
  let snapshot = session.advance(0, held).current
  while (!done(snapshot)) {
    const next = step(session, held)
    expect(next.step).toBe(snapshot.step + 1)
    expect(next.time).toBeLessThan(200)
    snapshot = next
  }
  return snapshot
}

/** Holds the keys until the Reset, and returns the last snapshot before it. */
function driveOff(session: DriveSession, held: HeldControls) {
  let last = session.advance(0, held).current
  for (let i = 0; i < 200 / STEP; i++) {
    const next = step(session, held)
    if (next.step === 0) return { last, reset: next }
    last = next
  }
  throw new Error('the Sedan never left')
}

/**
 * The last position before a Reset lies within the margin of the edge, and no
 * further inside than one step's travel.
 */
function expectAtEdge(coordinate: number, edge: number, outwards: 1 | -1, last: Snapshot) {
  const beyond = (coordinate - edge) * outwards
  expect(beyond).toBeLessThanOrEqual(MARGIN)
  expect(beyond).toBeGreaterThan(MARGIN - Math.abs(last.forwardSpeed) * STEP * 1.1)
}

async function expectAtStart(snapshot: Snapshot) {
  const fresh = await createDriveSession()
  expect(snapshot).toEqual(fresh.advance(0, none).current)
}

/** Up the Straight to z, then turned left until heading this far round. */
async function turnedLeftAt(z: number, heading: number) {
  const session = await createDriveSession()
  driveUntil(session, accelerate, (s) => s.position.z >= z)
  driveUntil(session, left, (s) => yaw(s) >= (heading * Math.PI) / 180)
  return session
}

test('the Straight and the Handling area have the glossary sizes and share an edge', () => {
  const { straight, handlingArea } = testingGround
  expect(straight.maxZ - straight.minZ).toBe(2000)
  expect(straight.maxX - straight.minX).toBe(20)
  expect(handlingArea.maxX - handlingArea.minX).toBe(300)
  expect(handlingArea.maxZ - handlingArea.minZ).toBe(300)
  // On the Sedan's left, which is +X.
  expect(handlingArea.minX).toBe(straight.maxX)
  expect(handlingArea.minZ).toBeGreaterThanOrEqual(straight.minZ)
  expect(handlingArea.maxZ).toBeLessThanOrEqual(straight.maxZ)
})

test('distance markers stand every 100 m from the start line, as far as the Straight goes', () => {
  const markers = distanceMarkers(testingGround)
  expect(markers.map((m) => m.distance)).toEqual(Array.from({ length: 19 }, (_, i) => (i + 1) * 100))
  for (const { distance, z } of markers) expect(z).toBe(testingGround.startLine + distance)
})

describe('leaving the Testing ground does a Reset', () => {
  test('off the right side of the Straight', async () => {
    const session = await createDriveSession()
    // At speed first: from a standstill the circle at full lock stays just on the Straight.
    driveUntil(session, accelerate, (s) => s.forwardSpeed >= 10)
    const { last, reset } = driveOff(session, right)
    expectAtEdge(last.position.x, -10, -1, last)
    await expectAtStart(reset)
  })

  test('off the left side of the Straight, past the Handling area', async () => {
    const session = await turnedLeftAt(350, 6)
    const { last } = driveOff(session, accelerate)
    expectAtEdge(last.position.x, 10, 1, last)
    expect(last.position.z).toBeGreaterThan(300 + MARGIN)
  })

  test('off the far end of the Straight', async () => {
    const session = await createDriveSession()
    const { last } = driveOff(session, accelerate)
    expectAtEdge(last.position.z, 1950, 1, last)
  })

  test('backwards off the near end of the Straight', async () => {
    const session = await createDriveSession()
    const { last } = driveOff(session, brake)
    expectAtEdge(last.position.z, -50, -1, last)
  })

  test('off the outer side of the Handling area', async () => {
    const session = await turnedLeftAt(100, 75)
    const { last } = driveOff(session, accelerate)
    expectAtEdge(last.position.x, 310, 1, last)
    expect(last.position.z).toBeGreaterThan(0)
    expect(last.position.z).toBeLessThan(300)
  })

  test('off the far side of the Handling area', async () => {
    const session = await turnedLeftAt(200, 30)
    const { last } = driveOff(session, accelerate)
    expectAtEdge(last.position.z, 300, 1, last)
    expect(last.position.x).toBeGreaterThan(10 + MARGIN)
  })
})

test('driving from the Straight into the Handling area and back does no Reset', async () => {
  const session = await turnedLeftAt(100, 75)
  driveUntil(session, accelerate, (s) => s.position.x > 60)
  driveUntil(session, left, (s) => Math.abs(yaw(s)) > 2.9)
  // Slowly enough that the turn back stays on the ground.
  driveUntil(session, { ...none, brake: true }, (s) => s.forwardSpeed < 8)
  driveUntil(session, left, (s) => yaw(s) > -1.6 && yaw(s) < 0)
  // On the pedal: released, engine braking stops the Sedan short of the Straight.
  driveUntil(session, accelerate, (s) => s.position.x < 0)
})

test('after leaving, held keys drive on just as in a fresh session', async () => {
  const used = await createDriveSession()
  driveOff(used, brake)
  const fresh = await createDriveSession()
  for (let i = 0; i < 3 / STEP; i++) expect(step(used, brake)).toEqual(step(fresh, brake))
})

test('leaving happens at the same place at 30, 60 and 144 frames per second', async () => {
  async function at(framesPerSecond: number) {
    const session = await createDriveSession()
    const sixths: Snapshot[] = []
    let frame = session.advance(0, none)
    for (let i = 0; i < 72; i++) {
      for (let j = 0; j < framesPerSecond / 6; j++) {
        frame = session.advance(1 / framesPerSecond, brake)
      }
      sixths.push(frame.current)
    }
    return sixths
  }

  const slow = await at(30)
  // It has been Reset at least once, or this would prove nothing.
  expect(slow.at(-1)!.step).toBeLessThan(12 / STEP)
  expect(await at(60)).toEqual(slow)
  expect(await at(144)).toEqual(slow)
})
