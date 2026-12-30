import { Object3D, PerspectiveCamera, Vector3 } from 'three'
import { describe, expect, test } from 'vitest'
import { createChaseView } from '../src/scene/chaseView'
import {
  createDriveSession,
  STEP,
  type Frame,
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
const level = { yaw: 0, pitch: 0 }
/** The chase view's turning cap, in rad/s. */
const CAP = 3

const wrapped = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))

/**
 * A Sedan at the origin and a camera chasing it. Headings are in radians from
 * +Z, positive towards +X, and the nose points along +Z.
 */
function chase() {
  const camera = new PerspectiveCamera()
  const view = createChaseView(camera)
  view.enter()
  const car = new Object3D()
  let step = 0
  const heading = () =>
    Math.atan2(car.position.x - camera.position.x, car.position.z - camera.position.z)
  return {
    heading,
    distance: () =>
      Math.hypot(car.position.x - camera.position.x, car.position.z - camera.position.z),
    /** One frame with the Sedan going at a speed towards a heading over the ground. */
    frame(speed: number, towards: number, elapsed: number, reverseEngaged = false) {
      const snapshot = {
        step: step++,
        groundVelocity: { x: speed * Math.sin(towards), y: 0, z: speed * Math.cos(towards) },
        reverseEngaged,
      } as Snapshot
      view.update(car, { previous: snapshot, current: snapshot, blend: 0 }, elapsed, level)
      return heading()
    },
  }
}

/** Holds a motion for long enough that the camera settles. */
function settle(view: ReturnType<typeof chase>, speed: number, towards: number, reverse = false) {
  for (let i = 0; i < 180; i++) view.frame(speed, towards, 1 / 60, reverse)
  return view.heading()
}

test('looks the way the Sedan is going in a backwards slide', () => {
  const view = chase()
  settle(view, 10, 0)
  expect(Math.abs(wrapped(settle(view, 10, 3) - 3))).toBeLessThan(1e-4)
})

test('stays behind the nose when backing up on purpose, however fast', () => {
  const view = chase()
  view.frame(0, 0, 0)
  for (let i = 0; i < 180; i++) {
    expect(view.frame(9, Math.PI, 1 / 60, true)).toBeCloseTo(0, 10)
  }
})

test('takes up the travel above 4 m/s and the nose again below 2 m/s', () => {
  const view = chase()
  view.frame(0, 0, 0)
  expect(settle(view, 3, 2)).toBeCloseTo(0)
  expect(settle(view, 5, 2)).toBeCloseTo(2)
  expect(settle(view, 3, 2)).toBeCloseTo(2)
  expect(settle(view, 1.5, 2)).toBeCloseTo(0)
  expect(settle(view, 3, 2)).toBeCloseTo(0)
})

test('swings round no faster than its cap', () => {
  const view = chase()
  let before = view.frame(10, 0, 0)
  let fastest = 0
  for (let i = 0; i < 180; i++) {
    const now = view.frame(10, 3.1, 1 / 60)
    fastest = Math.max(fastest, Math.abs(wrapped(now - before)) * 60)
    before = now
  }
  expect(fastest).toBeLessThan(CAP + 1e-6)
  expect(fastest).toBeGreaterThan(CAP - 1e-6)
  expect(before).toBeCloseTo(3.1)
})

test.each([0.5, 1, 1.5])('is in the same place after %f s at 30, 60 and 144 frames', (seconds) => {
  const [a, b, c] = [30, 60, 144].map((rate) => {
    const view = chase()
    view.frame(10, 0, 0)
    for (let i = 0; i < seconds * rate; i++) view.frame(15, 2.8, 1 / rate)
    return [view.heading(), view.distance()]
  })
  for (const other of [b!, c!]) {
    expect(other[0]).toBeCloseTo(a![0]!, 10)
    expect(other[1]).toBeCloseTo(a![1]!, 10)
  }
})

test('keeps its distance while the Sedan turns within a steady slide', () => {
  const view = chase()
  view.frame(12, 1, 0)
  const before = view.distance()
  for (let i = 0; i < 60; i++) view.frame(12, 1, 1 / 60)
  expect(view.distance()).toBeCloseTo(before, 10)
})

test.each([
  ['disengages', true],
  ['engages', false],
])('keeps its distance on the frame where reverse %s at 8 m/s', (_, before) => {
  const view = chase()
  view.frame(2, Math.PI, 0, before)
  // Gaining speed, so that the distance is stretched when reverse changes.
  for (let i = 1; i <= 60; i++) view.frame(2 + i / 10, Math.PI, 1 / 60, before)
  const stretched = view.distance()
  expect(Math.abs(stretched - 6.2)).toBeGreaterThan(0.3)
  // No time passes, so only the change of reverse could move the camera.
  view.frame(8, Math.PI, 0, !before)
  expect(view.distance()).toBeCloseTo(stretched, 10)
})

describe('on a drive', () => {
  /** Chases a real drive, one frame for each step. */
  async function follow() {
    const session = await createDriveSession()
    const camera = new PerspectiveCamera()
    const view = createChaseView(camera)
    view.enter()
    const car = new Object3D()
    function step(held: HeldControls) {
      const frame: Frame = session.advance(STEP, held)
      car.position.copy(frame.current.position)
      car.quaternion.copy(frame.current.orientation)
      view.update(car, frame, STEP, level)
      return frame.current
    }
    const looking = () =>
      Math.atan2(car.position.x - camera.position.x, car.position.z - camera.position.z)
    const nose = () => {
      const forward = new Vector3(0, 0, 1).applyQuaternion(car.quaternion)
      return Math.atan2(forward.x, forward.z)
    }
    const distance = () =>
      Math.hypot(car.position.x - camera.position.x, car.position.z - camera.position.z)
    return { step, looking, nose, distance }
  }

  test('in a spin it looks along the travel while the Sedan points away', async () => {
    const { step, looking, nose } = await follow()
    let snapshot = step(none)
    while (snapshot.forwardSpeed < 25) snapshot = step({ ...none, accelerate: true })
    let before = looking()
    let backwards = 0
    for (let i = 0; i < 4 / STEP; i++) {
      snapshot = step({ ...none, steerLeft: i < 2 / STEP, handbrake: i < 2 / STEP })
      // A hundredth of a radian a second allows for the camera moving with the Sedan.
      expect(Math.abs(wrapped(looking() - before)) / STEP).toBeLessThan(CAP + 0.01)
      before = looking()
      const { x, z } = snapshot.groundVelocity
      if (snapshot.forwardSpeed > -5 || Math.hypot(x, z) < 5) continue
      backwards += 1
      expect(Math.abs(wrapped(looking() - Math.atan2(x, z)))).toBeLessThan(0.2)
      expect(Math.abs(wrapped(looking() - nose()))).toBeGreaterThan(1.5)
    }
    expect(backwards).toBeGreaterThan(0.25 / STEP)
  })

  test('backing up on purpose it stays behind the Sedan', async () => {
    const { step, looking, nose } = await follow()
    for (let i = 0; i < 5 / STEP; i++) step({ ...none, brake: true })
    expect(Math.abs(wrapped(looking() - nose()))).toBeLessThan(0.01)
  })

  test('keeps a smooth distance from backing up to driving forwards', async () => {
    const { step, distance } = await follow()
    for (let i = 0; i < 4 / STEP; i++) step({ ...none, brake: true })
    let before = distance()
    let largest = 0
    let snapshot
    for (let i = 0; i < 4 / STEP; i++) {
      snapshot = step({ ...none, accelerate: true })
      largest = Math.max(largest, Math.abs(distance() - before))
      before = distance()
    }
    expect(snapshot!.reverseEngaged).toBe(false)
    expect(snapshot!.forwardSpeed).toBeGreaterThan(5)
    // The distance is 0.25 s of the gap between the speed and the trailing one.
    // The gap changes by the Sedan's acceleration, under 1.5 g, and by the
    // trailing speed catching up, at most 3.6 m/s over 0.35 s. Together that is
    // under 25 m/s², so the distance moves at under 6.25 m/s.
    expect(largest).toBeLessThan(6.25 * STEP)
  })
})
