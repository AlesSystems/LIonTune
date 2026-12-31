import { Texture, Vector3, type Object3D } from 'three'
import { describe, expect, test } from 'vitest'
import { createSedan } from '../src/scene/sedan'
import {
  createDriveSession,
  STEP,
  stockSetup,
  type Frame,
  type Snapshot,
} from '../src/simulation/driveSession'
import { accelerate, now, record } from './driving'

const { wheelRadius, wheelbase, cgHeight } = stockSetup
/** Where the axles are along the drawn car: as the Stock setup has them. */
const AXLES = [1.344, 1.344, -1.456, -1.456]

function draw(frame: Frame) {
  const { car, update } = createSedan(wheelRadius, new Texture())
  update(frame)
  car.updateMatrixWorld(true)
  const hubs = ['fl', 'fr', 'rl', 'rr'].map(
    (corner) => car.getObjectByName(`hub_${corner}`) as Object3D,
  )
  return { car, hubs }
}

const still = (snapshot: Snapshot): Frame => ({ previous: snapshot, current: snapshot, blend: 0 })

/** Where the simulation has each wheel, in the world. */
function wheelPlaces({ position, orientation, wheels }: Snapshot) {
  const { car } = createSedan(wheelRadius, new Texture())
  car.position.copy(position)
  car.quaternion.set(orientation.x, orientation.y, orientation.z, orientation.w)
  car.updateMatrixWorld(true)
  return wheels.map((wheel) => car.localToWorld(new Vector3().copy(wheel.centre)))
}

test('with the Stock weight distribution the car is drawn at the centre of gravity', async () => {
  const session = await createDriveSession()
  const snapshot = record(session, { ...accelerate, steerLeft: true }, 3).at(-1)!
  const { car, hubs } = draw(still(snapshot))
  expect(car.position.toArray()).toEqual(Object.values(snapshot.position))
  hubs.forEach((hub, i) => {
    expect(hub.position.toArray()).toEqual(Object.values(snapshot.wheels[i]!.centre))
  })
})

describe.each([0.35, 0.65])('with %d of the weight on the front', (frontWeightShare) => {
  const moved = wheelbase * (frontWeightShare - stockSetup.frontWeightShare)

  test('the wheels keep their places on the car, and the simulation’s in the world', async () => {
    const session = await createDriveSession({ ...stockSetup, frontWeightShare })
    const snapshot = now(session)
    const { car, hubs } = draw(still(snapshot))
    // The car is behind the centre of gravity by what that has moved forwards.
    expect(car.position.z).toBeCloseTo(-moved, 6)
    expect(car.position.y).toBeCloseTo(cgHeight, 6)
    const places = wheelPlaces(snapshot)
    hubs.forEach((hub, i) => {
      expect(hub.position.z).toBeCloseTo(AXLES[i]!, 12)
      expect(hub.getWorldPosition(new Vector3()).distanceTo(places[i]!)).toBeLessThan(1e-9)
    })
  })

  test('moving the weight under way shows no jump between frames', async () => {
    const session = await createDriveSession()
    record(session, accelerate, 2)
    const cornering = { ...accelerate, steerLeft: true }
    record(session, cornering, 1)
    session.adjust({ ...stockSetup, frontWeightShare })
    const { previous, current } = session.advance(STEP, cornering)
    // The centre of gravity has jumped along the car.
    const travelled = new Vector3().subVectors(current.position, previous.position).length()
    const unmoved = Math.hypot(previous.groundVelocity.x, previous.groundVelocity.z) * STEP
    expect(Math.abs(travelled - unmoved)).toBeGreaterThan(0.2)

    const drawn = [0, 0.25, 0.5, 0.75, 1].map((blend) => draw({ previous, current, blend }))
    const gaps = drawn.slice(1).map(({ car }, i) => car.position.distanceTo(drawn[i]!.car.position))
    // A quarter of a step's travel each time, give or take a turn's few millimetres.
    for (const gap of gaps) expect(Math.abs(gap - unmoved / 4)).toBeLessThan(0.005)
    for (const { hubs } of drawn) {
      hubs.forEach((hub, i) => expect(hub.position.z).toBeCloseTo(AXLES[i]!, 12))
    }
  })
})
