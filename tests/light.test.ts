import { PerspectiveCamera, ShaderMaterial, Texture, Vector3, type FogExp2 } from 'three'
import { describe, expect, test } from 'vitest'
import { castSedanShadows, createFog, createSunlight } from '../src/scene/ground/light'
import { createSky } from '../src/scene/ground/sky'
import { createSedanModel } from '../src/scene/sedanModel'
import { testingGround } from '../src/simulation/driveSession'

const { straight, handlingArea: area, startLine } = testingGround
/** Places the Sedan can be, from the near end to the far end. */
const PLACES = [
  [0, startLine],
  [0.37, 441.83],
  [area.maxX - 1, area.maxZ - 1],
  [straight.minX + 1, straight.maxZ - 1],
] as const

/** A chase camera behind a Sedan heading this way, radians from +Z. */
function cameraBehind(car: Vector3, heading: number) {
  const camera = new PerspectiveCamera()
  camera.position.set(car.x - 6 * Math.sin(heading), 1.8, car.z - 6 * Math.cos(heading))
  camera.lookAt(car.x, 0.4, car.z)
  return camera
}

type Sunlight = ReturnType<typeof createSunlight>

/** A point as the shadow map sees it: across, up and depth, in m. */
function inShadowMap({ sun }: Sunlight, point: Vector3) {
  sun.updateMatrixWorld()
  sun.target.updateMatrixWorld()
  sun.shadow.updateMatrices(sun)
  return point.clone().applyMatrix4(sun.shadow.camera.matrixWorldInverse)
}

function expectCovered(sunlight: Sunlight, point: Vector3) {
  const { left, right, top, bottom, near, far } = sunlight.sun.shadow.camera
  const at = inShadowMap(sunlight, point)
  expect(at.x).toBeGreaterThan(left)
  expect(at.x).toBeLessThan(right)
  expect(at.y).toBeGreaterThan(bottom)
  expect(at.y).toBeLessThan(top)
  expect(-at.z).toBeGreaterThan(near)
  expect(-at.z).toBeLessThan(far)
}

test('the sun stands 32 degrees up to the front right, so shadows fall to the rear left', () => {
  const sunlight = createSunlight()
  sunlight.update(new Vector3(), cameraBehind(new Vector3(), 0))
  const towards = sunlight.sun.position.clone().sub(sunlight.sun.target.position).normalize()
  const height = 2
  // Where the ray from the sun past a point this high meets the ground.
  const shadow = new Vector3(0, height, 0).addScaledVector(towards, -height / towards.y)
  expect(shadow.y).toBeCloseTo(0, 9)
  expect(shadow.x).toBeGreaterThan(0)
  expect(shadow.z).toBeLessThan(0)
  expect(Math.hypot(shadow.x, shadow.z)).toBeCloseTo(height / Math.tan((32 * Math.PI) / 180), 6)
})

test('the shadows cover the Sedan and 60 m ahead of it, whichever way it heads', () => {
  const sunlight = createSunlight()
  for (const [x, z] of PLACES) {
    for (let heading = 0; heading < 2 * Math.PI; heading += Math.PI / 8) {
      const car = new Vector3(x, 0.55, z)
      sunlight.update(car, cameraBehind(car, heading))
      expectCovered(sunlight, car)
      for (const distance of [30, 60]) {
        expectCovered(
          sunlight,
          new Vector3(x + distance * Math.sin(heading), 0, z + distance * Math.cos(heading)),
        )
      }
    }
  }
})

test('the shadow map moves only in whole texels', () => {
  const sunlight = createSunlight()
  const { left, right } = sunlight.sun.shadow.camera
  const texel = (right - left) / sunlight.sun.shadow.mapSize.x
  const fixed = new Vector3(3, 0, 20)
  const place = (x: number, z: number) => {
    const car = new Vector3(x, 0.55, z)
    sunlight.update(car, cameraBehind(car, 0.7))
    return inShadowMap(sunlight, fixed)
  }
  const first = place(0, 0)
  let moved = 0
  for (let i = 1; i <= 200; i++) {
    // Less than a texel at a time.
    const now = place(i * texel * 0.23, i * texel * 0.31)
    for (const shift of [(now.x - first.x) / texel, (now.y - first.y) / texel]) {
      expect(Math.abs(shift - Math.round(shift))).toBeLessThan(1e-6)
      moved = Math.max(moved, Math.abs(shift))
    }
  }
  expect(moved).toBeGreaterThan(10)
})

describe('a camera looking straight down or up', () => {
  test.each([-1, 1])('keeps the last way ahead (%i)', (way) => {
    const sunlight = createSunlight()
    const car = new Vector3(0, 0.55, 100)
    sunlight.update(car, cameraBehind(car, Math.PI / 2))
    const before = sunlight.sun.target.position.clone()

    const camera = new PerspectiveCamera()
    camera.position.set(car.x, 10, car.z)
    camera.rotation.x = (way * Math.PI) / 2
    sunlight.update(car, camera)
    expect(sunlight.sun.position.toArray().every(Number.isFinite)).toBe(true)
    expect(sunlight.sun.target.position.distanceTo(before)).toBeCloseTo(0, 9)
  })

  test('is finite from the first frame', () => {
    const sunlight = createSunlight()
    const camera = new PerspectiveCamera()
    camera.rotation.x = -Math.PI / 2
    sunlight.update(new Vector3(), camera)
    expect(sunlight.sun.position.toArray().every(Number.isFinite)).toBe(true)
  })
})

test("the haze is the colour of the sky's horizon", () => {
  const sky = createSky(new Texture()).material as ShaderMaterial
  const fog: FogExp2 = createFog()
  expect(fog.color.getHex()).toBe(sky.uniforms.uHorizon!.value.getHex())
})

test("the Sedan's body and four tyres cast shadows", () => {
  const car = createSedanModel(0.32, new Texture())
  castSedanShadows(car)
  for (const name of ['paint', 'tyre_fl', 'tyre_fr', 'tyre_rl', 'tyre_rr']) {
    expect(car.getObjectByName(name)!.castShadow, name).toBe(true)
  }
  expect(car.getObjectByName('rim_fl')!.castShadow).toBe(false)
})

test('a Sedan model without an outline part is noticed', () => {
  const car = createSedanModel(0.32, new Texture())
  car.getObjectByName('tyre_rl')!.removeFromParent()
  expect(() => castSedanShadows(car)).toThrow('tyre_rl')
})
