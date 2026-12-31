/**
 * Where everything painted on the Testing ground lies, in m. Sizes the
 * simulation's data does not name are set here.
 *
 * The straight lines of paint are not laid over the asphalt. The ground is one
 * flat grid, cut along every paint edge, and each cell is paint, asphalt or
 * grass, so nothing overlaps and nothing can flicker. Its cells are also small
 * near anywhere the Sedan can be: a few huge triangles make depth so imprecise
 * on some renderers that the Sedan's shadow flickers out.
 */
import { BufferGeometry, Float32BufferAttribute } from 'three'
import { distanceMarkers, type Area, type TestingGround } from '../../simulation/driveSession'

export const PAINT = 0xeeede4

/** What a cell of the grid is, as its `kind` attribute holds it. */
export const KIND = { asphalt: 0, paint: 1, faint: 2, grass: 3 } as const
type Kind = (typeof KIND)[keyof typeof KIND]

/** Circles of known radius to corner around: centre from the Handling area's corner. */
export const CIRCLES = [
  { x: 80, z: 100, radius: 50 },
  { x: 70, z: 220, radius: 25 },
]
/** A slalom, from the Handling area's corner: cones this far apart along z. */
export const SLALOM = { x: 190, z: 60, spacing: 18, count: 8 }
/** Spacing of the faint squares on the Handling area. */
const SQUARE = 25

/** The grass reaches this far beyond the areas, to where the haze hides its edge. */
const SURROUNDINGS = 3000
/** The largest side of a cell near the areas. */
const CELL = 20
const LINE = 0.3
/** Edge lines stop this far short of the edge itself. */
const INSET = 0.15
const MARKER_LINE = 0.5
const START_LINE = 1
/** The Straight's dashed lines: painted for DASH out of every PERIOD metres. */
const DASH = 3
const PERIOD = 9

/** A half-open stretch of one axis. */
type Span = readonly [from: number, to: number]
/** The outline of the stripe a painted cell is part of, where its paint wears. */
type Stripe = readonly [minX: number, minZ: number, maxX: number, maxZ: number]

/** Further off than any cell, for a side on which a stripe has no edge. */
const OPEN = 1e4
const NO_STRIPE: Stripe = [-OPEN, -OPEN, OPEN, OPEN]
const alongZ = ([from, to]: Span): Stripe => [from, -OPEN, to, OPEN]
const alongX = ([from, to]: Span): Stripe => [-OPEN, from, OPEN, to]

const within = (v: number, [from, to]: Span) => v >= from && v < to
const centred = (at: number, width: number): Span => [at - width / 2, at + width / 2]
const inside = (area: Area, x: number, z: number) =>
  within(x, [area.minX, area.maxX]) && within(z, [area.minZ, area.maxZ])

/** Sorted cuts through one axis, with no gap near the areas wider than CELL. */
function cuts(from: number, to: number, edges: number[]) {
  const far = [30, 70, 150, 310, 630, 1500, SURROUNDINGS]
  const sorted = [from, to, ...edges, ...far.flatMap((d) => [from - d, to + d])].sort(
    (a, b) => a - b,
  )
  const result = [sorted[0]!]
  for (const next of sorted.slice(1)) {
    const last = result.at(-1)!
    // Cuts that all but coincide would leave slivers.
    if (next - last < 1e-6) continue
    const near = next > from - far[0]! && last < to + far[0]!
    const parts = near ? Math.ceil((next - last) / CELL) : 1
    for (let i = 1; i <= parts; i++) result.push(last + ((next - last) * i) / parts)
  }
  return result
}

/** The grid, with each cell's `kind` and `stripe` for the surface's shader. */
export function groundGeometry(ground: TestingGround) {
  const { straight, handlingArea: area, startLine } = ground

  const centre = centred((straight.minX + straight.maxX) / 2, LINE)
  const sides: Span[] = [
    [straight.minX + INSET, straight.minX + INSET + LINE],
    [straight.maxX - INSET - LINE, straight.maxX - INSET],
  ]
  const dashes: Span[] = []
  for (let z = straight.minZ; z < straight.maxZ; z += PERIOD) {
    dashes.push([z, Math.min(z + DASH, straight.maxZ)])
  }
  const bars: Span[] = [
    centred(startLine, START_LINE),
    ...distanceMarkers(ground).map(({ z }) => centred(z, MARKER_LINE)),
  ]
  const squares = (from: number, to: number) =>
    Array.from({ length: Math.ceil((to - from) / SQUARE) - 1 }, (_, i) =>
      centred(from + (i + 1) * SQUARE, LINE / 2),
    )
  const squaresX = squares(area.minX, area.maxX)
  const squaresZ = squares(area.minZ, area.maxZ)
  const rimX: Span = [area.maxX - INSET - LINE, area.maxX - INSET]
  const rimsZ: Span[] = [
    [area.minZ + INSET, area.minZ + INSET + LINE],
    [area.maxZ - INSET - LINE, area.maxZ - INSET],
  ]

  function cellAt(x: number, z: number): [Kind, Stripe] {
    if (inside(straight, x, z)) {
      const bar = bars.find((span) => within(z, span))
      if (bar) return [KIND.paint, [straight.minX, bar[0], straight.maxX, bar[1]]]
      const dash = dashes.find((span) => within(z, span))
      const side = sides.find((span) => within(x, span))
      // The side shared with the Handling area is dashed: it may be crossed.
      const shared = x > 0 && within(z, [area.minZ, area.maxZ])
      if (side && !shared) return [KIND.paint, alongZ(side)]
      const line = side ?? (within(x, centre) ? centre : undefined)
      if (line && dash) return [KIND.paint, [line[0], dash[0], line[1], dash[1]]]
      return [KIND.asphalt, NO_STRIPE]
    }
    if (inside(area, x, z)) {
      if (within(x, rimX)) return [KIND.paint, alongZ(rimX)]
      const rim = rimsZ.find((span) => within(z, span))
      if (rim) return [KIND.paint, alongX(rim)]
      const squareX = squaresX.find((span) => within(x, span))
      if (squareX) return [KIND.faint, alongZ(squareX)]
      const squareZ = squaresZ.find((span) => within(z, span))
      if (squareZ) return [KIND.faint, alongX(squareZ)]
      return [KIND.asphalt, NO_STRIPE]
    }
    return [KIND.grass, NO_STRIPE]
  }

  const xs = cuts(straight.minX, area.maxX, [
    straight.maxX,
    ...[centre, ...sides, ...squaresX, rimX].flat(),
  ])
  const zs = cuts(straight.minZ, straight.maxZ, [
    area.minZ,
    area.maxZ,
    ...[...dashes, ...bars, ...squaresZ, ...rimsZ].flat(),
  ])

  const positions: number[] = []
  const normals: number[] = []
  const kinds: number[] = []
  const stripes: number[] = []
  const indices: number[] = []
  for (let j = 1; j < zs.length; j++) {
    const [z0, z1] = [zs[j - 1]!, zs[j]!]
    for (let i = 1; i < xs.length; i++) {
      const [x0, x1] = [xs[i - 1]!, xs[i]!]
      const [kind, stripe] = cellAt((x0 + x1) / 2, (z0 + z1) / 2)
      const first = positions.length / 3
      positions.push(x0, 0, z0, x0, 0, z1, x1, 0, z1, x1, 0, z0)
      for (let corner = 0; corner < 4; corner++) {
        normals.push(0, 1, 0)
        kinds.push(kind)
        stripes.push(...stripe)
      }
      indices.push(first, first + 1, first + 2, first, first + 2, first + 3)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  geometry.setAttribute('kind', new Float32BufferAttribute(kinds, 1))
  geometry.setAttribute('stripe', new Float32BufferAttribute(stripes, 4))
  geometry.setIndex(indices)
  return geometry
}
