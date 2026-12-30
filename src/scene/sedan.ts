import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from 'three'
import type { Frame } from '../simulation/driveSession'

const TYRE_WIDTH = 0.22

/** A plain box on four wheels, placed by blending a frame's two snapshots. */
export function createSedan(wheelRadius: number) {
  const car = new Group()

  const body = new Mesh(
    new BoxGeometry(1.4, 0.55, 4.4),
    new MeshStandardMaterial({ color: 0x14326e, roughness: 0.4 }),
  )
  body.position.y = 0.15 // inside the wheels, so that all four show
  car.add(body)

  const tyre = new CylinderGeometry(wheelRadius, wheelRadius, TYRE_WIDTH, 24)
  tyre.rotateZ(Math.PI / 2)
  const rubber = new MeshStandardMaterial({ color: 0x17181a, roughness: 0.9 })
  // A bar across each side of the wheel, so that spin can be seen.
  const spoke = new BoxGeometry(TYRE_WIDTH + 0.02, wheelRadius * 1.5, 0.07)
  const metal = new MeshStandardMaterial({ color: 0xc8ccd2, roughness: 0.4 })
  const wheels = [0, 1, 2, 3].map(() => {
    const wheel = new Group()
    wheel.add(new Mesh(tyre, rubber), new Mesh(spoke, metal))
    car.add(wheel)
    return wheel
  })

  const position = new Vector3()
  const orientation = new Quaternion()
  const lerp = (from: number, to: number, t: number) => from + (to - from) * t

  function update({ previous, current, blend }: Frame) {
    car.position.copy(previous.position).lerp(position.copy(current.position), blend)
    const { x, y, z, w } = current.orientation
    car.quaternion
      .copy(previous.orientation)
      .slerp(orientation.set(x, y, z, w), blend)
    wheels.forEach((wheel, i) => {
      const before = previous.wheels[i]!
      const after = current.wheels[i]!
      wheel.position.copy(before.centre).lerp(position.copy(after.centre), blend)
      wheel.rotation.x = lerp(before.spinAngle, after.spinAngle, blend)
    })
  }

  return { car, update }
}
