/**
 * The Testing ground as seen: asphalt and its paint, rubber on it, grass beyond,
 * distance boards and cones, and the sky over it. Its sizes come from the
 * simulation's data.
 */
import {
  BoxGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SRGBColorSpace,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { distanceMarkers, type TestingGround } from '../simulation/driveSession'
import { SLALOM } from './ground/layout'
import { createCircles, createRubber } from './ground/marks'
import { createSky } from './ground/sky'
import { createSurface } from './ground/surface'
import { noiseTexture } from './ground/textures'

const CONE = 0xe8641e
/** The boards are unlit, so this keeps them from glowing beside what is lit. */
const BOARD_BRIGHTNESS = 0.93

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

  const sheets = new Mesh(
    mergeGeometries(faces),
    new MeshBasicMaterial({ map: texture, color: new Color().setScalar(BOARD_BRIGHTNESS) }),
  )
  sheets.castShadow = posts.castShadow = true
  return [sheets, posts]
}

/** Cones to weave between. Like the boards, they are only for show. */
function cones({ handlingArea: area }: TestingGround) {
  const height = 0.7
  const mesh = new InstancedMesh(
    new ConeGeometry(0.22, height, 16),
    // Lifted a little, so the side away from the sun still reads as orange.
    new MeshStandardMaterial({ color: CONE, emissive: 0x2a1206, roughness: 0.6 }),
    SLALOM.count,
  )
  const place = new Matrix4()
  for (let i = 0; i < SLALOM.count; i++) {
    place.makeTranslation(area.minX + SLALOM.x, height / 2, area.minZ + SLALOM.z + i * SLALOM.spacing)
    mesh.setMatrixAt(i, place)
  }
  mesh.castShadow = true
  return mesh
}

export function createTestingGround(ground: TestingGround, anisotropy: number): Group {
  const group = new Group()
  const noise = noiseTexture(anisotropy)
  group.add(
    createSurface(ground, anisotropy, noise),
    createSky(noise),
    createCircles(ground),
    createRubber(ground, anisotropy),
    ...boards(ground, anisotropy),
    cones(ground),
  )
  return group
}
