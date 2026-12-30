import { Quaternion, Vector3, type Object3D, type Texture } from 'three'
import { stockSetup, type Frame, type Snapshot } from '../simulation/driveSession'
import { CORNERS, createSedanModel } from './sedanModel'

/**
 * How far the steering wheel turns for each radian at the front wheels. A road
 * car has about 14, which is more than a turn each way here and too fast to
 * read at full lock. 8 gives about 260 degrees.
 */
const STEERING_RATIO = 8

/**
 * The model is drawn around the point midway between the axles as the Stock setup
 * has it: this far ahead of the centre of gravity, in m. The arithmetic mirrors
 * the simulation's for where the wheels are, so that the stock offset is exactly 0.
 */
const STOCK_MIDDLE =
  (stockSetup.wheelbase * (1 - stockSetup.frontWeightShare) +
    (stockSetup.wheelbase * (1 - stockSetup.frontWeightShare) - stockSetup.wheelbase)) /
  2

/**
 * How far ahead of the centre of gravity the model belongs, in m: none unless the
 * weight has moved. The wheels say where the axles are.
 */
const modelPlace = ({ wheels }: Snapshot) =>
  (wheels[0]!.centre.z + wheels[2]!.centre.z) / 2 - STOCK_MIDDLE

/**
 * The Sedan, placed by blending a frame's two snapshots. It moves nothing but
 * the named nodes, whatever hangs from them.
 *
 * `car` sits at one place on the car, not at the centre of gravity, so that the
 * body keeps its place over the wheels, and the views and shadow with it.
 */
export function createSedan(wheelRadius: number, reflections: Texture) {
  const car = createSedanModel(wheelRadius, reflections)
  const node = (name: string): Object3D => {
    const found = car.getObjectByName(name)
    if (!found) throw new Error(`The Sedan model has no node "${name}"`)
    return found
  }
  const steeringWheel = node('steering_wheel')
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
    // Blended like the rest, so that moving the weight mid-drive shows no jump.
    const place = lerp(modelPlace(previous), modelPlace(current), blend)
    car.translateZ(place)
    wheels.forEach(({ hub, steer, spin }, i) => {
      const before = previous.wheels[i]!
      const after = current.wheels[i]!
      hub.position.copy(before.centre).lerp(position.copy(after.centre), blend)
      hub.position.z -= place
      steer.rotation.y = lerp(before.steerAngle, after.steerAngle, blend)
      spin.rotation.x = lerp(before.spinAngle, after.spinAngle, blend)
    })
    // The front wheels' average. Steering left is positive, which to the driver
    // is anticlockwise: negative about the wheel's forward axis.
    const front = (wheels[0]!.steer.rotation.y + wheels[1]!.steer.rotation.y) / 2
    steeringWheel.rotation.z = -front * STEERING_RATIO
  }

  return { car, update }
}
