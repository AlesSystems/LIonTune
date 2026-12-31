/**
 * Marks that the grid can't follow: the circles and the rubber. They lie in the
 * asphalt's plane, pulled towards the camera in depth only, and write no depth,
 * so the Sedan's shadow above them is tested against the asphalt alone.
 */
import {
  BufferGeometry,
  CircleGeometry,
  DataTexture,
  Float32BufferAttribute,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  RingGeometry,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { distanceMarkers, type TestingGround } from '../../simulation/driveSession'
import { CIRCLES, SLALOM } from './layout'
import { random } from './random'

/** The circles are wider than the straight lines, to be seen across the Handling area. */
const CIRCLE_LINE = 0.5
/** A little under the straight lines' white, as the circles show no wear. */
const CIRCLE_PAINT = 0xdddcd3
/** A tyre's track, and how far the wheels of a pair run from the Sedan's middle, in m. */
const TRACK = 0.24
const WHEELS = [-0.8, 0.8]
/** Metres of a rubber mark that the track's picture covers before it repeats. */
const REPEAT = 9

const onTheGround = {
  depthWrite: false,
  polygonOffset: true,
  polygonOffsetFactor: -2,
  polygonOffsetUnits: -4,
}

export function createCircles({ handlingArea: area }: TestingGround) {
  const shapes = CIRCLES.flatMap(({ x, z, radius }) =>
    [
      new RingGeometry(radius - CIRCLE_LINE / 2, radius + CIRCLE_LINE / 2, 160),
      new CircleGeometry(0.5, 24),
    ].map((shape) => shape.rotateX(-Math.PI / 2).translate(area.minX + x, 0, area.minZ + z)),
  )
  const mesh = new Mesh(
    mergeGeometries(shapes),
    new MeshStandardMaterial({ color: CIRCLE_PAINT, roughness: 0.96, ...onTheGround }),
  )
  // After the asphalt it lies on.
  mesh.renderOrder = 1
  mesh.receiveShadow = true
  return mesh
}

/** A tyre track's opacity: soft edges, two grooves, and patchy along. It repeats. */
function trackTexture(anisotropy: number) {
  const [width, height, patches] = [64, 256, 32]
  const rng = random(31)
  const strengths = Array.from({ length: patches }, () => rng.between(0.55, 1))
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    const at = (y / height) * patches
    const i = Math.floor(at)
    const next = strengths[(i + 1) % patches]!
    const along = strengths[i]! + (next - strengths[i]!) * (at - i)
    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width
      const edge = Math.min(1, Math.min(u, 1 - u) / 0.22)
      const groove = Math.abs(u - 0.36) < 0.035 || Math.abs(u - 0.64) < 0.035 ? 0.55 : 1
      const alpha = edge * groove * along * rng.between(0.7, 1)
      data.set([255, 255, 255, Math.round(alpha * 255)], (y * width + x) * 4)
    }
  }
  const texture = new DataTexture(data, width, height)
  texture.wrapT = RepeatWrapping
  texture.magFilter = LinearFilter
  texture.minFilter = LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = anisotropy
  texture.needsUpdate = true
  return texture
}

/** A point on the ground for each t from 0 to 1. */
type Path = (t: number) => [x: number, z: number]

/** Rubber left by earlier drives, all in one mesh. */
export function createRubber(ground: TestingGround, anisotropy: number) {
  const { handlingArea: area, startLine } = ground
  const rng = random(77)
  const positions: number[] = []
  const uvs: number[] = []
  const colours: number[] = []

  /** A strip along a path, its opacity following `strength`. */
  function ribbon(path: Path, length: number, strength: (t: number) => number) {
    const steps = Math.max(8, Math.ceil(length / 1.2))
    const rung = (i: number) => {
      const t = i / steps
      const [x, z] = path(t)
      const [ax, az] = path(Math.max(0, t - 0.002))
      const [bx, bz] = path(Math.min(1, t + 0.002))
      const run = Math.hypot(bx - ax, bz - az) || 1
      // Half a track across the way the path runs.
      const [nx, nz] = [((bz - az) / run) * (TRACK / 2), (-(bx - ax) / run) * (TRACK / 2)]
      return {
        sides: [
          [x - nx, 0, z - nz],
          [x + nx, 0, z + nz],
        ],
        v: (t * length) / REPEAT,
        alpha: strength(t),
      }
    }
    let from = rung(0)
    for (let i = 1; i <= steps; i++) {
      const to = rung(i)
      // Two triangles, wound to face up.
      for (const [end, side] of [[from, 0], [to, 1], [from, 1], [from, 0], [to, 0], [to, 1]] as const) {
        positions.push(...end.sides[side]!)
        uvs.push(side, end.v)
        colours.push(1, 1, 1, end.alpha)
      }
      from = to
    }
  }

  // Launches from the start line: offset from the middle, length, darkness.
  for (const [offset, length, dark] of [[0.1, 58, 0.62], [-4.9, 36, 0.4], [4.7, 47, 0.33], [-1.1, 22, 0.3]] as const) {
    const sway = rng.between(-0.6, 0.6)
    for (const wheel of WHEELS) {
      ribbon(
        (t) => [offset + wheel + sway * Math.sin(t * 2.6) * t, startLine + 0.6 + t * length],
        length,
        (t) => dark * Math.min(1, t * 30) * (1 - t) ** 1.3,
      )
    }
  }
  // Braking before some of the distance bars: which one, offset, length.
  const markers = distanceMarkers(ground)
  for (const [distance, offset, length] of [[100, 4.6, 26], [300, -4.4, 34], [300, 0.4, 22], [500, 4.9, 45], [800, -0.5, 55], [1000, -4.8, 38], [1500, 4.5, 48]] as const) {
    const marker = markers.find((m) => m.distance === distance)
    if (!marker) continue
    const sway = rng.between(-0.5, 0.5)
    for (const wheel of WHEELS) {
      ribbon(
        (t) => [offset + wheel + sway * t * t, marker.z - length - 3 + t * length],
        length,
        (t) => 0.55 * t ** 1.4 * Math.min(1, (1 - t) * 14),
      )
    }
  }
  /** Fades a mark in over the first `rise` of its way and out over the last `fall`. */
  const ends = (t: number, rise: number, fall: number) => Math.min(1, t / rise, (1 - t) / fall)
  // Arcs beside the circles.
  for (const { x, z, radius } of CIRCLES) {
    const [cx, cz] = [area.minX + x, area.minZ + z]
    for (let k = 0; k < 7; k++) {
      // Mostly outside the line.
      const off = (rng() < 0.7 ? 1 : -1) * rng.between(1.2, 3.8)
      const start = rng.between(0, Math.PI * 2)
      const sweep = rng.between(1.1, 3.6)
      const drift = rng.between(-1, 1)
      const dark = rng.between(0.22, 0.5)
      for (const wheel of WHEELS) {
        ribbon(
          (t) => {
            const angle = start + sweep * t
            const r = radius + off + wheel + drift * t
            return [cx + r * Math.cos(angle), cz + r * Math.sin(angle)]
          },
          sweep * radius,
          (t) => dark * ends(t, 0.2, 0.25),
        )
      }
    }
  }
  // Weaving through the slalom, from a lead-in before the first cone.
  const lead = 14
  const run = SLALOM.spacing * (SLALOM.count - 1) + 2 * lead
  for (const [shift, swing, dark] of [[0, 2.4, 0.42], [0.5, 3.1, 0.3], [-0.4, 2, 0.26]] as const) {
    for (const wheel of WHEELS) {
      ribbon(
        (t) => {
          const along = t * run - lead
          return [
            area.minX + SLALOM.x + shift + wheel + swing * Math.cos((along / SLALOM.spacing) * Math.PI),
            area.minZ + SLALOM.z + along,
          ]
        },
        run,
        (t) => dark * ends(t, 0.1, 0.1),
      )
    }
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
  geometry.setAttribute('color', new Float32BufferAttribute(colours, 4))
  const mesh = new Mesh(
    geometry,
    new MeshBasicMaterial({
      color: 0x121110,
      map: trackTexture(anisotropy),
      vertexColors: true,
      transparent: true,
      ...onTheGround,
    }),
  )
  // Before the Sedan's glass and shadow patch, which are see-through too.
  mesh.renderOrder = -1
  return mesh
}
