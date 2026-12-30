import { Euler, MathUtils, Quaternion, Vector3, type PerspectiveCamera } from 'three'
import type { View } from './view'

/** The driver's eyes, in the body's frame: left of the middle (+X), in m. */
const EYE = new Vector3(0.36, 0.72, -0.2)
/** Looks a little down the road, in radians. */
const REST_PITCH = MathUtils.degToRad(-6)
/** Vertical field of view in degrees: about 93 sideways on a 16:9 screen. */
const FIELD_OF_VIEW = 62

/**
 * Sits at the driver's head and moves with the body, so that its pitch and roll
 * are seen as the weight moves.
 */
export function createCockpitView(camera: PerspectiveCamera): View {
  const turn = new Quaternion()
  const euler = new Euler(0, 0, 0, 'YXZ')

  return {
    lookLimits: {
      yaw: MathUtils.degToRad(150),
      up: MathUtils.degToRad(45),
      down: MathUtils.degToRad(40),
    },
    enter() {
      camera.fov = FIELD_OF_VIEW
      camera.updateProjectionMatrix()
    },
    update(car, _frame, _elapsed, look) {
      camera.position.copy(EYE).applyQuaternion(car.quaternion).add(car.position)
      // The camera looks along -Z and the Sedan faces +Z: half a turn apart.
      euler.set(REST_PITCH + look.pitch, Math.PI - look.yaw, 0)
      camera.quaternion.copy(car.quaternion).multiply(turn.setFromEuler(euler))
    },
  }
}
