/**
 * The Testing ground as plain data, in metres, for the Reset at its edges and
 * for drawing it. The Sedan starts at the origin facing +Z, so its left is +X.
 */

/** A rectangle on the flat ground. */
export interface Area {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

export interface TestingGround {
  straight: Readonly<Area>
  handlingArea: Readonly<Area>
  /** The z of the Straight's start line. */
  startLine: number
  /** Distance between the markers along the Straight, counted from the start line. */
  markerSpacing: number
  /** How far the centre of gravity may be outside both areas before a Reset. */
  resetMargin: number
}

export const testingGround: Readonly<TestingGround> = Object.freeze({
  straight: Object.freeze({ minX: -10, maxX: 10, minZ: -50, maxZ: 1950 }),
  handlingArea: Object.freeze({ minX: 10, maxX: 310, minZ: 0, maxZ: 300 }),
  startLine: 0,
  markerSpacing: 100,
  resetMargin: 2.5,
})

/** The distance from a point to an area, zero inside it. */
const distanceTo = ({ minX, maxX, minZ, maxZ }: Area, x: number, z: number) =>
  Math.hypot(Math.max(minX - x, 0, x - maxX), Math.max(minZ - z, 0, z - maxZ))

export const hasLeft = (ground: TestingGround, x: number, z: number) =>
  Math.min(distanceTo(ground.straight, x, z), distanceTo(ground.handlingArea, x, z)) >
  ground.resetMargin

/** Every marker that fits on the Straight: its distance from the start line and its z. */
export function distanceMarkers({ straight, startLine, markerSpacing }: TestingGround) {
  const count = Math.floor((straight.maxZ - startLine) / markerSpacing)
  return Array.from({ length: count }, (_, i) => {
    const distance = (i + 1) * markerSpacing
    return { distance, z: startLine + distance }
  })
}
