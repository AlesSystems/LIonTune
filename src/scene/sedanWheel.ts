/**
 * One corner's wheel and brake, around the wheel's centre with the axle along X.
 * `side` is 1 on the left and -1 on the right: the way the outer face looks.
 */
import {
  type BufferGeometry,
  CylinderGeometry,
  Group,
  LatheGeometry,
  type Material,
  Vector2,
} from 'three'
import { box, merged, smoothed } from './sedanParts'

export interface WheelMaterials {
  rubber: Material
  alloy: Material
  caliper: Material
}

const TYRE_HALF_WIDTH = 0.11
const SPOKES = 5

/** A ring around the axle, from [radius, distance along the axle] points. */
function turned(points: [number, number][]): BufferGeometry {
  const profile = points.map(([radius, x]) => new Vector2(radius, x))
  return new LatheGeometry(profile, 32).rotateZ(-Math.PI / 2)
}

/** A disc on the axle. */
function disc(radius: number, thickness: number, x: number): BufferGeometry {
  return new CylinderGeometry(radius, radius, thickness, 32).rotateZ(-Math.PI / 2).translate(x, 0, 0)
}

export function createWheelParts(wheelRadius: number, side: 1 | -1, materials: WheelMaterials) {
  const rim = wheelRadius * 0.68
  const half = TYRE_HALF_WIDTH
  const tyre = merged(
    'tyre',
    [
      // Lathe faces look outwards when the points run towards +X.
      smoothed(
        turned([
          [rim, -half + 0.012], [wheelRadius - 0.035, -half], [wheelRadius - 0.008, -half + 0.025],
          [wheelRadius, -half + 0.05], [wheelRadius, half - 0.05],
          [wheelRadius - 0.008, half - 0.025], [wheelRadius - 0.035, half], [rim, half - 0.012],
        ]).toNonIndexed(),
      ),
    ],
    materials.rubber,
  )

  const face = side * 0.08
  const parts: BufferGeometry[] = [
    // The lip round the outer face, and the barrel behind it, seen from within.
    smoothed(
      turned(
        side === 1
          ? [[rim + 0.004, 0.092], [rim - 0.022, 0.1], [rim - 0.028, 0.07], [rim - 0.028, -0.08]]
          : [[rim - 0.028, 0.08], [rim - 0.028, -0.07], [rim - 0.022, -0.1], [rim + 0.004, -0.092]],
      ).toNonIndexed(),
    ),
    disc(0.05, 0.035, face),
    // The brake disc.
    disc(rim - 0.055, 0.022, side * 0.005),
  ]
  for (let i = 0; i < SPOKES; i++) {
    const spoke = box(0.028, rim - 0.04, 0.05, [face, (rim - 0.04) / 2 + 0.02, 0])
    parts.push(spoke.rotateX((i * 2 * Math.PI) / SPOKES))
  }

  // The caliper straddles the rear of the disc and stays put as the wheel turns.
  const caliper = merged(
    'caliper',
    [box(0.065, 0.13, 0.055, [side * 0.018, 0, -(rim - 0.075)])],
    materials.caliper,
  )

  const rimMesh = merged('rim', parts, materials.alloy)
  const spinning = new Group()
  spinning.add(tyre, rimMesh)
  return { spinning, tyre, rim: rimMesh, caliper }
}
