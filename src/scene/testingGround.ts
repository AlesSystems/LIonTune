/**
 * The Testing ground as seen: asphalt and its paint, grass beyond, distance
 * boards and cones. Its sizes come from the simulation's data.
 *
 * The straight lines of paint are not laid over the asphalt. The ground is one
 * flat grid, cut along every paint edge, and each cell is paint, asphalt or
 * grass, so nothing overlaps and nothing can flicker. Its cells are also small
 * near anywhere the Sedan can be: a few huge triangles make depth so imprecise
 * on some renderers that the Sedan's shadow flickers out.
 */
import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  ConeGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  RingGeometry,
  SRGBColorSpace,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { distanceMarkers, type Area, type TestingGround } from '../simulation/driveSession'

export const ASPHALT = 0x6e7073
const PAINT = 0xe6e6e0
const FAINT_PAINT = 0x94979b
const GRASS = [0x6c7a58, 0x67744f] as const
const CONE = 0xe8641e

/** The grass reaches this far beyond the areas, in m. */
const SURROUNDINGS = 1500
/** The largest side of a cell near the areas, in m. */
const CELL = 20
const LINE = 0.3
/** The circles are wider, to be seen across the Handling area. */
const CIRCLE_LINE = 0.5
/** Edge lines stop this far short of the edge itself, in m. */
const INSET = 0.15
const MARKER_LINE = 0.5
const START_LINE = 1
/** The Straight's dashed lines: painted for DASH out of every PERIOD metres. */
const DASH = 3
const PERIOD = 9
/** Spacing of the faint squares on the Handling area, in m. */
const SQUARE = 25

/** Circles of known radius to corner around: centre from the area's corner, in m. */
const CIRCLES = [
  { x: 80, z: 100, radius: 50 },
  { x: 70, z: 220, radius: 25 },
]
/** A slalom, from the Handling area's corner: cones this far apart along z. */
const SLALOM = { x: 190, z: 60, spacing: 18, count: 8 }

/** A half-open stretch of one axis. */
type Span = readonly [from: number, to: number]

const within = (v: number, [from, to]: Span) => v >= from && v < to
const centred = (at: number, width: number): Span => [at - width / 2, at + width / 2]
const inside = (area: Area, x: number, z: number) =>
  within(x, [area.minX, area.maxX]) && within(z, [area.minZ, area.maxZ])

/** Sorted cuts through one axis, with no gap near the areas wider than CELL. */
function cuts(from: number, to: number, edges: number[]) {
  const far = [30, 70, 150, 310, 630, SURROUNDINGS]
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

/** The flat ground, with all its straight paint. */
function surface(ground: TestingGround) {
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

  const colours = {
    asphalt: new Color(ASPHALT),
    paint: new Color(PAINT),
    faint: new Color(FAINT_PAINT),
    grass: GRASS.map((hex) => new Color(hex)),
  }

  function colourAt(x: number, z: number) {
    if (inside(straight, x, z)) {
      if (bars.some((bar) => within(z, bar))) return colours.paint
      const dashed = dashes.some((dash) => within(z, dash))
      // The side shared with the Handling area is dashed: it may be crossed.
      const shared = x > 0 && within(z, [area.minZ, area.maxZ])
      if (sides.some((side) => within(x, side)) && (!shared || dashed)) return colours.paint
      return within(x, centre) && dashed ? colours.paint : colours.asphalt
    }
    if (inside(area, x, z)) {
      if (within(x, rimX) || rimsZ.some((rim) => within(z, rim))) return colours.paint
      const square =
        squaresX.some((line) => within(x, line)) || squaresZ.some((line) => within(z, line))
      return square ? colours.faint : colours.asphalt
    }
    // Two greens in large squares, so that the grass shows speed and distance.
    return colours.grass[Math.abs(Math.floor(x / 40) + Math.floor(z / 40)) % 2]!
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
  const tints: number[] = []
  const indices: number[] = []
  for (let j = 1; j < zs.length; j++) {
    const [z0, z1] = [zs[j - 1]!, zs[j]!]
    for (let i = 1; i < xs.length; i++) {
      const [x0, x1] = [xs[i - 1]!, xs[i]!]
      const { r, g, b } = colourAt((x0 + x1) / 2, (z0 + z1) / 2)
      const first = positions.length / 3
      positions.push(x0, 0, z0, x0, 0, z1, x1, 0, z1, x1, 0, z0)
      for (let corner = 0; corner < 4; corner++) {
        normals.push(0, 1, 0)
        tints.push(r, g, b)
      }
      indices.push(first, first + 1, first + 2, first, first + 2, first + 3)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(tints, 3))
  geometry.setIndex(indices)
  return new Mesh(geometry, new MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }))
}

/**
 * The circles, which the grid can't follow. They lie in the asphalt's plane,
 * pulled towards the camera in depth only, and write no depth, so the Sedan's
 * shadow above them is tested against the asphalt alone.
 */
function circles({ handlingArea: area }: TestingGround) {
  const shapes = CIRCLES.flatMap(({ x, z, radius }) =>
    [new RingGeometry(radius - CIRCLE_LINE / 2, radius + CIRCLE_LINE / 2, 160), new CircleGeometry(0.5, 24)].map(
      (shape) => shape.rotateX(-Math.PI / 2).translate(area.minX + x, 0, area.minZ + z),
    ),
  )
  const mesh = new Mesh(
    mergeGeometries(shapes),
    new MeshStandardMaterial({
      color: PAINT,
      roughness: 0.95,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    }),
  )
  // After the asphalt it lies on.
  mesh.renderOrder = 1
  return mesh
}

/** A board beside the Straight at each marker, on the Sedan's right. */
function boards(ground: TestingGround, anisotropy: number) {
  const markers = distanceMarkers(ground)
  const [width, height, middle] = [2.6, 1.3, 1.45]
  const x = ground.straight.minX - width / 2 - 0.3

  // All the numbers share one picture, so all the boards are one draw call.
  const [columns, cellWidth, cellHeight] = [4, 256, 128]
  const rows = Math.ceil(markers.length / columns)
  const picture = document.createElement('canvas')
  picture.width = columns * cellWidth
  picture.height = rows * cellHeight
  const pen = picture.getContext('2d')!
  pen.font = 'bold 104px system-ui, sans-serif'
  pen.textAlign = 'center'
  pen.textBaseline = 'middle'

  const faces = markers.map(({ distance, z }, i) => {
    const [column, row] = [i % columns, Math.floor(i / columns)]
    const [left, top] = [column * cellWidth, row * cellHeight]
    pen.fillStyle = '#16181b'
    pen.fillRect(left, top, cellWidth, cellHeight)
    pen.fillStyle = '#ffffff'
    pen.fillRect(left + 7, top + 7, cellWidth - 14, cellHeight - 14)
    pen.fillStyle = '#16181b'
    pen.fillText(String(distance), left + cellWidth / 2, top + cellHeight / 2 + 4, cellWidth - 32)

    const face = new PlaneGeometry(width, height)
    const uv = face.getAttribute('uv')
    for (let v = 0; v < uv.count; v++) {
      uv.setXY(v, (column + uv.getX(v)) / columns, 1 - (row + 1 - uv.getY(v)) / rows)
    }
    // Turned to face the Sedan coming up the Straight.
    return face.rotateY(Math.PI).translate(x, middle, z)
  })
  const texture = new CanvasTexture(picture)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = anisotropy

  const postHeight = middle - height / 2
  const posts = new InstancedMesh(
    new BoxGeometry(0.1, postHeight, 0.1),
    new MeshStandardMaterial({ color: 0x33363a }),
    markers.length * 2,
  )
  const place = new Matrix4()
  markers.forEach(({ z }, i) => {
    for (const [j, side] of [-1, 1].entries()) {
      place.makeTranslation(x + side * (width / 2 - 0.3), postHeight / 2, z + 0.06)
      posts.setMatrixAt(2 * i + j, place)
    }
  })

  return [new Mesh(mergeGeometries(faces), new MeshBasicMaterial({ map: texture })), posts]
}

/** Cones to weave between. Like the boards, they are only for show. */
function cones({ handlingArea: area }: TestingGround) {
  const height = 0.7
  const mesh = new InstancedMesh(
    new ConeGeometry(0.22, height, 16),
    // Lifted a little, so the side away from the sun still reads as orange.
    new MeshStandardMaterial({ color: CONE, emissive: CONE, emissiveIntensity: 0.25, roughness: 0.6 }),
    SLALOM.count,
  )
  const place = new Matrix4()
  for (let i = 0; i < SLALOM.count; i++) {
    place.makeTranslation(area.minX + SLALOM.x, height / 2, area.minZ + SLALOM.z + i * SLALOM.spacing)
    mesh.setMatrixAt(i, place)
  }
  return mesh
}

export function createTestingGround(ground: TestingGround, anisotropy: number): Group {
  const group = new Group()
  group.add(surface(ground), circles(ground), ...boards(ground, anisotropy), cones(ground))
  return group
}
