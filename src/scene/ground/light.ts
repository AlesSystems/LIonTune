/**
 * The light on the Testing ground: a late afternoon sun with its shadows, the
 * sky's fill and the haze.
 */
import {
  DirectionalLight,
  FogExp2,
  HemisphereLight,
  type Camera,
  type Object3D,
  Vector3,
} from 'three'
import { CORNERS } from '../sedanModel'

/** The colour of the sky at the horizon. Also the haze's, so that they meet unseen. */
export const HORIZON = 0xc0c3c3

export const EXPOSURE = 1.1

/** The sun's height, and its bearing from straight ahead (+Z) towards the right (-X). */
const ELEVATION = (32 * Math.PI) / 180
const AZIMUTH = (62 * Math.PI) / 180
export const SUN_DIRECTION = new Vector3(
  -Math.sin(AZIMUTH) * Math.cos(ELEVATION),
  Math.sin(ELEVATION),
  Math.cos(AZIMUTH) * Math.cos(ELEVATION),
)

const FOG_DENSITY = 0.0005

/** Half the side of the square that the sun's shadows cover, in m. */
const SHADOW_REACH = 55
/** The square's middle lies this far ahead of the Sedan, the way the camera looks, in m. */
const SHADOW_AHEAD = 30
const SHADOW_MAP = 2048
/** From the square's middle to where the shadows are cast from, in m. */
const SUN_DISTANCE = 150

export const createFog = () => new FogExp2(HORIZON, FOG_DENSITY)

/** The sun and the sky's fill. `update` keeps the shadows round what is in view. */
export function createSunlight() {
  const sun = new DirectionalLight(0xffe3bf, 4.3)
  sun.castShadow = true
  sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP)
  const box = sun.shadow.camera
  box.left = box.bottom = -SHADOW_REACH
  box.right = box.top = SHADOW_REACH
  box.near = 20
  box.far = 280
  sun.shadow.intensity = 0.85
  sun.shadow.bias = -0.0002
  sun.shadow.normalBias = 0.035
  sun.shadow.radius = 2
  const fill = new HemisphereLight(0xcbd8ea, 0x857763, 1.75)

  /** The shadow map's own axes, as Three.js turns its camera. */
  const across = new Vector3(0, 1, 0).cross(SUN_DIRECTION).normalize()
  const upward = SUN_DIRECTION.clone().cross(across)
  const texel = (2 * SHADOW_REACH) / SHADOW_MAP
  const looking = new Vector3()
  const ahead = new Vector3(0, 0, 1)
  const centre = new Vector3()

  /** Moves `centre` along one axis to a whole number of texels. */
  function snap(axis: Vector3) {
    const at = centre.dot(axis)
    centre.addScaledVector(axis, Math.round(at / texel) * texel - at)
  }

  function update(car: Vector3, camera: Camera) {
    camera.getWorldDirection(looking).setY(0)
    // Looking straight down or up there is no way ahead: keep the last one.
    if (looking.lengthSq() > 1e-6) ahead.copy(looking).normalize()
    centre.set(car.x, 0, car.z).addScaledVector(ahead, SHADOW_AHEAD)
    // In whole texels, so that the shadows' edges don't shimmer.
    snap(across)
    snap(upward)
    sun.target.position.copy(centre)
    sun.position.copy(centre).addScaledVector(SUN_DIRECTION, SUN_DISTANCE)
  }

  return { sun, fill, update }
}

/** The parts that make the Sedan's outline. Only they cast, for few draw calls. */
const OUTLINE = ['paint', 'trim', 'glass', ...CORNERS.map((corner) => `tyre_${corner}`)]

export function castSedanShadows(car: Object3D) {
  for (const name of OUTLINE) {
    const part = car.getObjectByName(name)
    if (!part) throw new Error(`The Sedan model has no node "${name}"`)
    part.castShadow = true
  }
}
