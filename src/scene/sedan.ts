import { Quaternion, Vector3, type Object3D, type Texture } from 'three'
import type { Frame } from '../simulation/driveSession'
import { CORNERS, createSedanModel } from './sedanModel'

/**
 * The Sedan, placed by blending a frame's two snapshots. It moves nothing but
 * the named nodes, whatever hangs from them.
 */
export function createSedan(wheelRadius: number, reflections: Texture) {
  const car = createSedanModel(wheelRadius, reflections)
  const node = (name: string): Object3D => {
    const found = car.getObjectByName(name)
    if (!found) throw new Error(`The Sedan model has no node "${name}"`)
    return found
  }
  const wheels = CORNERS.map((corner) => ({
    hub: node(`hub_${corner}`),
    steer: node(`steer_${corner}`),
    spin: node(`spin_${corner}`),
  }))

  const position = new Vector3()
  const orientation = new Quaternion()
  const lerp = (from: number, to: number, t: number) => from + (to - from) * t

  function update({ previous, current, blend }: Frame) {
    car.position.copy(previous.position).lerp(position.copy(current.position), blend)
    const { x, y, z, w } = current.orientation
    car.quaternion
      .copy(previous.orientation)
      .slerp(orientation.set(x, y, z, w), blend)
    wheels.forEach(({ hub, steer, spin }, i) => {
      const before = previous.wheels[i]!
      const after = current.wheels[i]!
      hub.position.copy(before.centre).lerp(position.copy(after.centre), blend)
      // Radians, positive to the Sedan's left. The snapshot has no steering yet.
      const steerAngle = 0
      steer.rotation.y = steerAngle
      spin.rotation.x = lerp(before.spinAngle, after.spinAngle, blend)
    })
  }

  return { car, update }
}
