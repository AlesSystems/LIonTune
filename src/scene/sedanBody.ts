/**
 * The Sedan's body in simple shapes, in the body's frame: the origin is the
 * centre of gravity, +Z is forwards and +X is left.
 *
 * The lower body is a run of cross-sections from tail to nose, which gives the
 * wheel arches and an open tub under the glass. The cabin is separate panels,
 * so that it is hollow and can be seen through.
 */
import { type BufferGeometry, Group, type Material, TorusGeometry } from 'three'
import { createSedanInterior, createSteeringWheel } from './sedanInterior'
import { beam, box, merged, mirrored, type Point, quad, smoothed, triangles } from './sedanParts'

export interface BodyMaterials {
  paint: Material
  trim: Material
  glass: Material
  bright: Material
  headlight: Material
  tailLight: Material
  cabin: Material
  seats: Material
  lining: Material
}

/** Where the wheels are at rest, which the arches are cut around. */
const AXLES = [1.344, -1.456]
const WHEEL_CENTRE_HEIGHT = -0.19
const ARCH_RADIUS = 0.4
/** Half the width between the wheel wells. */
const WELL_HALF_WIDTH = 0.5
const TAIL = -2.41
const NOSE = 2.25
/** The open tub under the glass runs between these. */
const TUB_REAR = -1.02
const TUB_FRONT = 0.88
const TUB_FLOOR = -0.24

/** Straight lines through [z, value] points. */
function along(points: readonly (readonly [number, number])[]) {
  return (z: number) => {
    const next = points.findIndex(([at]) => at >= z)
    if (next <= 0) return points[next === 0 ? 0 : points.length - 1]![1]
    const [z0, v0] = points[next - 1]!
    const [z1, v1] = points[next]!
    return v0 + ((v1 - v0) * (z - z0)) / (z1 - z0)
  }
}

const halfWidth = along([
  [TAIL, 0.79], [-2.3, 0.86], [-1.9, 0.91], [-1.46, 0.925],
  [1.34, 0.925], [1.8, 0.9], [2.12, 0.83], [NOSE, 0.72],
])
/** The belt line: the foot of the glass, and the top of the bonnet and boot. */
const beltHeight = along([
  [TAIL, 0.36], [-2.33, 0.47], [-1.9, 0.49], [-1.6, 0.475], [-0.3, 0.42],
  [0.98, 0.42], [1.55, 0.35], [2.05, 0.24], [2.18, 0.17], [NOSE, 0.09],
])
const floorHeight = along([
  [TAIL, -0.1], [-2.25, -0.28], [-1.95, -0.34], [1.9, -0.34], [2.15, -0.31], [NOSE, -0.23],
])

/** The lower edge of the body's side, lifted over the wheels. */
function sillHeight(z: number) {
  let height = floorHeight(z)
  for (const axle of AXLES) {
    const reach = ARCH_RADIUS ** 2 - (z - axle) ** 2
    if (reach > 0) height = Math.max(height, WHEEL_CENTRE_HEIGHT + Math.sqrt(reach))
  }
  return height
}

interface Section {
  z: number
  tub: boolean
  /** The left half, from the middle of the floor round to the middle of the top. */
  ring: Point[]
}

function section(z: number, tub: boolean): Section {
  const width = halfWidth(z)
  const belt = beltHeight(z)
  const floor = floorHeight(z)
  const sill = sillHeight(z)
  const shoulder = Math.min(Math.max(0.14, sill + 0.07), belt - 0.07)
  const outline: [number, number][] = [
    [0, floor],
    [WELL_HALF_WIDTH, floor],
    [WELL_HALF_WIDTH, sill],
    [width - 0.04, sill],
    [width, sill + 0.04],
    [width, shoulder],
    [width - 0.025, belt - 0.05],
    [width - 0.09, belt],
    [Math.min(0.75, width - 0.1), belt + 0.005],
    [Math.min(0.73, width - 0.11), tub ? TUB_FLOOR : belt + 0.012],
    [0, tub ? TUB_FLOOR : belt + 0.03],
  ]
  return { z, tub, ring: outline.map(([x, y]) => [x, y, z]) }
}

function sections(): Section[] {
  const places = new Set<number>([TAIL, NOSE, -2.33, -2.3, -1.6, 0.98, 2.12, 2.18])
  for (let z = TAIL; z < NOSE; z += 0.1) places.add(z)
  // Close together over the arches, so that they are round.
  for (const axle of AXLES) {
    for (let i = 0; i <= 24; i++) places.add(axle - ARCH_RADIUS * Math.cos((i * Math.PI) / 24))
  }
  const list = [...places]
    .filter((z) => Math.abs(z - TUB_REAR) > 0.02 && Math.abs(z - TUB_FRONT) > 0.02)
    .map((z) => section(z, z > TUB_REAR && z < TUB_FRONT))
  // Two sections in one place make each end wall of the tub.
  for (const z of [TUB_REAR, TUB_FRONT]) list.push(section(z, false), section(z, true))
  const order = (s: Section) => (s.tub ? 0 : s.z < 0 ? -1 : 1)
  return list.sort((a, b) => a.z - b.z || order(a) - order(b))
}

/** Splits the lower body into what is painted and what is dark. */
function lowerBody(): { paint: BufferGeometry; dark: BufferGeometry } {
  const paint: Point[] = []
  const dark: Point[] = []
  const list = sections()
  const add = (into: Point[], a: Point, b: Point, c: Point) => {
    // Both sides; mirroring turns a triangle over, so two corners swap.
    into.push(a, b, c, mirrored(a), mirrored(c), mirrored(b))
  }
  for (let s = 1; s < list.length; s++) {
    const from = list[s - 1]!
    const to = list[s]!
    for (let i = 1; i < from.ring.length; i++) {
      // The floor, the wheel wells and the tub are dark.
      const inside = i <= 3 || (i >= 9 && (from.tub || to.tub))
      const [a, b, c, d] = [from.ring[i - 1]!, from.ring[i]!, to.ring[i]!, to.ring[i - 1]!]
      add(inside ? dark : paint, a, b, c)
      add(inside ? dark : paint, a, c, d)
    }
  }
  // Close the tail and the nose with fans.
  for (const [end, facing] of [[list[0]!, -1], [list.at(-1)!, 1]] as const) {
    const middle: Point = [0, 0.05, end.z]
    for (let i = 1; i < end.ring.length; i++) {
      const [a, b] = [end.ring[i - 1]!, end.ring[i]!]
      if (facing === 1) add(paint, middle, a, b)
      else add(paint, middle, b, a)
    }
  }
  return { paint: smoothed(triangles(paint)), dark: smoothed(triangles(dark)) }
}

/** The roof: a thin, slightly domed shell between the two screens. */
function roof(): BufferGeometry {
  // z and the height of the roof's edge.
  const run = [[0.21, 0.89], [0.08, 0.925], [-0.14, 0.945], [-0.45, 0.95], [-0.68, 0.937], [-0.88, 0.897]]
  const rings = run.map(([z, y]): Point[] =>
    [[0, y! + 0.04], [0.35, y! + 0.03], [0.58, y! + 0.012], [0.635, y! - 0.015], [0.6, y! - 0.03], [0, y!]]
      .map(([x, height]) => [x!, height!, z!]),
  )
  const corners: Point[] = []
  const add = (a: Point, b: Point, c: Point) =>
    corners.push(a, b, c, mirrored(a), mirrored(c), mirrored(b))
  // The run goes rearwards, so the triangles wind the other way to the body's.
  for (let s = 1; s < rings.length; s++) {
    const [from, to] = [rings[s - 1]!, rings[s]!]
    for (let i = 1; i < from.length; i++) {
      add(from[i - 1]!, to[i - 1]!, to[i]!)
      add(from[i - 1]!, to[i]!, from[i]!)
    }
  }
  return smoothed(triangles(corners))
}

export function createSedanBody(materials: BodyMaterials): Group {
  const shell = lowerBody()
  const paint = [shell.paint, roof()]
  const trim = [shell.dark]
  const glass: BufferGeometry[] = []
  const bright: BufferGeometry[] = []
  const headlight: BufferGeometry[] = []
  const tailLight: BufferGeometry[] = []

  // The left side's corners of the cabin. "Foot" is on the belt line.
  const screenFoot: Point = [0.8, 0.42, 0.98]
  const screenTop: Point = [0.62, 0.9, 0.22]
  const middleFoot: Point = [0.815, 0.425, -0.24]
  const middleTop: Point = [0.625, 0.94, -0.28]
  const rearFoot: Point = [0.81, 0.45, -1.05]
  const rearTop: Point = [0.615, 0.9, -0.87]
  const tailFoot: Point = [0.8, 0.475, -1.62]

  // Screens.
  glass.push(
    quad(screenFoot, screenTop, mirrored(screenTop), mirrored(screenFoot)),
    quad(tailFoot, mirrored(tailFoot), mirrored(rearTop), rearTop),
  )
  for (const side of [1, -1]) {
    const at = (p: Point): Point => (side === 1 ? p : mirrored(p))
    // Every pane faces outwards, so that from inside none is drawn and the
    // road is seen untinted. Mirroring turns a pane over, so the right side
    // runs the other way round.
    const pane = (a: Point, b: Point, c: Point, d: Point) =>
      side === 1 ? quad(at(a), at(b), at(c), at(d)) : quad(at(d), at(c), at(b), at(a))
    glass.push(
      pane(screenFoot, middleFoot, middleTop, screenTop),
      pane(middleFoot, rearFoot, rearTop, middleTop),
    )
    // The wide rear pillar, from both sides so that it shows from inside.
    const pillar: Point[] = [at(rearFoot), at(tailFoot), at(rearTop)]
    paint.push(triangles(pillar), triangles([pillar[0]!, pillar[2]!, pillar[1]!]))
    paint.push(
      beam(at(screenFoot), at(screenTop), 0.05),
      beam(at(screenTop), at(middleTop), 0.04),
      beam(at(middleTop), at(rearTop), 0.04),
      beam(at(rearTop), at(tailFoot), 0.05),
    )
    trim.push(
      beam(at(middleFoot), at(middleTop), 0.07),
      beam(at(rearFoot), at(rearTop), 0.035),
      beam(at(screenFoot), at(middleFoot), 0.03),
      beam(at(middleFoot), at(tailFoot), 0.03),
    )

    // Door lines and handles.
    for (const z of [0.78, -0.24, -1.02]) {
      const width = halfWidth(z)
      const knee: Point = [side * (width + 0.001), 0.14, z]
      trim.push(
        beam([side * (width + 0.001), -0.27, z], knee, 0.011),
        beam(knee, [side * (width - 0.024), beltHeight(z) - 0.05, z], 0.011),
      )
    }
    for (const z of [-0.08, -0.86]) {
      bright.push(box(0.02, 0.035, 0.15, [side * (halfWidth(z) - 0.008), 0.29, z]))
    }
    // Sill.
    trim.push(box(0.03, 0.09, 1.86, [side * 0.915, -0.29, -0.056]))
    // Arch lips, from sill to sill.
    for (const axle of AXLES) {
      const below = Math.asin((WHEEL_CENTRE_HEIGHT + 0.33) / ARCH_RADIUS)
      const lip = new TorusGeometry(ARCH_RADIUS + 0.006, 0.018, 6, 36, Math.PI + 2 * below)
      lip.rotateZ(-below).rotateY(Math.PI / 2)
      trim.push(lip.translate(side * (halfWidth(axle) - 0.008), WHEEL_CENTRE_HEIGHT, axle))
    }
    // Door mirror.
    paint.push(box(0.17, 0.11, 0.1, [side * 0.99, 0.52, 0.66]))
    trim.push(beam([side * 0.82, 0.45, 0.68], [side * 0.93, 0.49, 0.67], 0.04))

    headlight.push(box(0.34, 0.085, 0.07, [side * 0.49, 0.035, NOSE - 0.022]))
    tailLight.push(box(0.4, 0.11, 0.05, [side * 0.52, 0.27, TAIL - 0.004]))
  }

  // Grille, lower intake, and the valance and number plate recess at the tail.
  trim.push(
    box(0.5, 0.1, 0.03, [0, 0.015, NOSE]),
    box(1.0, 0.07, 0.03, [0, -0.15, NOSE]),
    box(1.45, 0.12, 0.05, [0, -0.1, TAIL + 0.01]),
    box(0.55, 0.14, 0.02, [0, 0.13, TAIL - 0.002]),
  )
  for (const x of [-0.5, 0.5]) bright.push(box(0.13, 0.06, 0.16, [x, -0.24, TAIL + 0.1]))

  const interior = createSedanInterior()
  trim.push(...interior.trim)
  bright.push(...interior.bright)

  const body = new Group()
  body.name = 'body'
  body.add(
    merged('cabin', interior.cabin, materials.cabin),
    merged('seats', interior.seats, materials.seats),
    merged('lining', interior.lining, materials.lining),
    createSteeringWheel(materials.cabin, materials.bright),
    merged('paint', paint, materials.paint),
    merged('trim', trim, materials.trim),
    merged('glass', glass, materials.glass),
    merged('bright', bright, materials.bright),
    merged('headlights', headlight, materials.headlight),
    merged('tail_lights', tailLight, materials.tailLight),
  )
  return body
}
