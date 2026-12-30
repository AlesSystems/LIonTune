import { type BufferGeometry, Vector3 } from 'three'
import { describe, expect, test } from 'vitest'
import { groundGeometry, KIND } from '../src/scene/ground/layout'
import { createCircles, createRubber } from '../src/scene/ground/marks'
import { createSurface } from '../src/scene/ground/surface'
import { distanceMarkers, testingGround } from '../src/simulation/driveSession'

const { straight, handlingArea: area } = testingGround
const ground = groundGeometry(testingGround)

/** The grid's cells, read back from its corners. */
const cells = (() => {
  const position = ground.getAttribute('position')
  const kind = ground.getAttribute('kind')
  return Array.from({ length: position.count / 4 }, (_, i) => ({
    minX: position.getX(4 * i),
    minZ: position.getZ(4 * i),
    maxX: position.getX(4 * i + 2),
    maxZ: position.getZ(4 * i + 2),
    kind: kind.getX(4 * i),
  }))
})()

function kindAt(x: number, z: number) {
  const cell = cells.find((c) => x >= c.minX && x < c.maxX && z >= c.minZ && z < c.maxZ)
  if (!cell) throw new Error(`no cell holds ${x}, ${z}`)
  return cell.kind
}

/** How far each triangle's area is, seen from above; negative if it faces down. */
function triangleAreas(geometry: BufferGeometry) {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry
  const position = flat.getAttribute('position')
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()]
  return Array.from({ length: position.count / 3 }, (_, i) => {
    a.fromBufferAttribute(position, 3 * i)
    b.fromBufferAttribute(position, 3 * i + 1)
    c.fromBufferAttribute(position, 3 * i + 2)
    return b.sub(a).cross(c.sub(a)).y / 2
  })
}

/** Across the Straight, clear of its edges. */
const across = Array.from({ length: 39 }, (_, i) => -9.5 + i * 0.5)

test('the start line is paint 1 m long across the Straight', () => {
  for (const x of across) {
    expect(kindAt(x, -0.45)).toBe(KIND.paint)
    expect(kindAt(x, 0.45)).toBe(KIND.paint)
  }
  // Clear of the centre line, asphalt on both sides of it.
  for (const z of [-0.55, 0.55]) expect(kindAt(4, z)).toBe(KIND.asphalt)
})

test('a paint bar lies at every 100 m and none midway', () => {
  for (const { z } of distanceMarkers(testingGround)) {
    expect(kindAt(4, z)).toBe(KIND.paint)
    expect(kindAt(-4, z)).toBe(KIND.paint)
    expect(kindAt(4, z - 50)).toBe(KIND.asphalt)
    expect(kindAt(-4, z - 50)).toBe(KIND.asphalt)
  }
})

test('the centre line is painted 3 m of every 9, from the near end', () => {
  // Between the first two distance bars.
  for (let z = straight.minZ + 18 * 9; z < straight.minZ + 20 * 9; z += 9) {
    for (const [along, kind] of [[0.1, KIND.paint], [2.9, KIND.paint], [3.1, KIND.asphalt], [8.9, KIND.asphalt]]) {
      expect(kindAt(0, z + along!)).toBe(kind)
    }
  }
})

test('the shared edge is dashed along the Handling area and solid elsewhere', () => {
  const inGap = (z: number) => (((z - straight.minZ) % 9) + 9) % 9 > 3
  let gaps = 0
  for (let z = straight.minZ + 0.25; z < 420; z += 0.5) {
    // The distance bars cross the lines.
    if (Math.abs(z - Math.round(z / 100) * 100) < 0.5) continue
    const beside = z > area.minZ && z < area.maxZ
    const open = beside && inGap(z)
    if (open) gaps++
    expect(kindAt(9.7, z)).toBe(open ? KIND.asphalt : KIND.paint)
    // The far side is never dashed.
    expect(kindAt(-9.7, z)).toBe(KIND.paint)
  }
  expect(gaps).toBeGreaterThan(300)
})

test('grass lies just outside every edge, and asphalt just inside the edge line', () => {
  const out = 0.05
  const inward = 0.6
  // Clear of the squares and the bars.
  for (const z of [13, 137, 263]) {
    expect(kindAt(straight.minX - out, z)).toBe(KIND.grass)
    expect(kindAt(straight.minX + inward, z)).toBe(KIND.asphalt)
    expect(kindAt(area.maxX + out, z)).toBe(KIND.grass)
    expect(kindAt(area.maxX - inward, z)).toBe(KIND.asphalt)
  }
  for (const x of [13, 137, 263]) {
    expect(kindAt(x, area.minZ - out)).toBe(KIND.grass)
    expect(kindAt(x, area.minZ + inward)).toBe(KIND.asphalt)
    expect(kindAt(x, area.maxZ + out)).toBe(KIND.grass)
    expect(kindAt(x, area.maxZ - inward)).toBe(KIND.asphalt)
  }
  expect(kindAt(4, straight.minZ - out)).toBe(KIND.grass)
  expect(kindAt(4, straight.maxZ + out)).toBe(KIND.grass)
  expect(kindAt(straight.maxX + out, 1050)).toBe(KIND.grass)
  expect(kindAt(straight.maxX - inward, 1050)).toBe(KIND.asphalt)
})

test('faint lines cross the Handling area every 25 m, inside three solid edge lines', () => {
  // Off the lines both ways, at 13 m into a square.
  for (let d = 25; d < 300; d += 25) {
    expect(kindAt(area.minX + d, area.minZ + 13)).toBe(KIND.faint)
    expect(kindAt(area.minX + 13, area.minZ + d)).toBe(KIND.faint)
    expect(kindAt(area.minX + d + 12, area.minZ + 13)).toBe(KIND.asphalt)
    expect(kindAt(area.minX + 13, area.minZ + d + 12)).toBe(KIND.asphalt)
  }
  for (let d = 5; d < 300; d += 10) {
    expect(kindAt(area.maxX - 0.3, area.minZ + d)).toBe(KIND.paint)
    expect(kindAt(area.minX + d, area.minZ + 0.3)).toBe(KIND.paint)
    expect(kindAt(area.minX + d, area.maxZ - 0.3)).toBe(KIND.paint)
  }
})

test('the circles have radii of 50 and 25 m to the middle of their line', () => {
  const position = createCircles(testingGround).geometry.getAttribute('position')
  // Where each circle's middle is, from the start point.
  for (const [x, z, radius] of [[90, 100, 50], [80, 220, 25]] as const) {
    const reach = Array.from({ length: position.count }, (_, i) =>
      Math.hypot(position.getX(i) - x, position.getZ(i) - z),
    ).filter((r) => r > 1 && r < radius + 5)
    expect(Math.min(...reach)).toBeCloseTo(radius - 0.25, 3)
    expect(Math.max(...reach)).toBeCloseTo(radius + 0.25, 3)
  }
})

test('the cells tile one flat rectangle without gaps or overlap', () => {
  ground.computeBoundingBox()
  const { min, max } = ground.boundingBox!
  expect(min.y).toBe(0)
  expect(max.y).toBe(0)
  const areas = triangleAreas(ground)
  expect(areas.every((a) => a > 0)).toBe(true)
  const total = areas.reduce((sum, a) => sum + a, 0)
  expect(total / ((max.x - min.x) * (max.z - min.z))).toBeCloseTo(1, 6)
  // Each way, the stretches follow one another, and every pair of them is one cell.
  const stretches = (spans: [number, number][]) => {
    const unique = [...new Map(spans.map((span) => [span.join(), span])).values()]
    unique.sort(([a], [b]) => a - b)
    unique.slice(1).forEach(([from], i) => expect(from).toBe(unique[i]![1]))
    return unique.length
  }
  const columns = stretches(cells.map((c) => [c.minX, c.maxX]))
  const rows = stretches(cells.map((c) => [c.minZ, c.maxZ]))
  expect(cells).toHaveLength(columns * rows)
  expect(new Set(cells.map((c) => `${c.minX},${c.minZ}`)).size).toBe(cells.length)
})

describe('rubber', () => {
  const rubber = createRubber(testingGround, 1).geometry

  test('lies flat on the asphalt inside the areas, facing up', () => {
    const position = rubber.getAttribute('position')
    expect(position.count).toBeGreaterThan(0)
    for (let i = 0; i < position.count; i++) {
      const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)]
      expect(y).toBe(0)
      const onAsphalt = [straight, area].some(
        (a) => x > a.minX && x < a.maxX && z > a.minZ && z < a.maxZ,
      )
      expect(onAsphalt, `${x}, ${z}`).toBe(true)
    }
    expect(triangleAreas(rubber).every((a) => a > 0)).toBe(true)
  })
})

test('building twice gives the same ground', () => {
  const build = () => {
    const surface = createSurface(testingGround, 1)
    return [surface, createCircles(testingGround), createRubber(testingGround, 1)].map((mesh) =>
      Object.entries(mesh.geometry.attributes).map(([name, attribute]) => [name, attribute.array]),
    )
  }
  expect(build()).toEqual(build())
})
