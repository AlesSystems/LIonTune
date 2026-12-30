import {
  CanvasTexture,
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  RepeatWrapping,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three'
import type { DriveSession, HeldControls } from '../simulation/driveSession'
import { createSedan } from './sedan'

const SKY = 0x8ec5ee
const ASPHALT = 0x6e7073
const GRID_LINE = 0xb4b7bb
const MAX_PIXEL_RATIO = 2
const GROUND_SIZE = 4000
const GRID_SPACING = 5
/** The camera's place behind and above the Sedan, in m. */
const CAMERA_DISTANCE = 7
const CAMERA_HEIGHT = 2.2

/** Asphalt with a line every GRID_SPACING metres each way, so that motion shows. */
function gridTexture(anisotropy: number): CanvasTexture {
  const tile = document.createElement('canvas')
  tile.width = tile.height = 256
  const pen = tile.getContext('2d')!
  const css = (color: number) => `#${color.toString(16).padStart(6, '0')}`
  pen.fillStyle = css(GRID_LINE)
  pen.fillRect(0, 0, 256, 256)
  pen.fillStyle = css(ASPHALT)
  pen.fillRect(2, 2, 252, 252)

  const texture = new CanvasTexture(tile)
  texture.colorSpace = SRGBColorSpace
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.repeat.setScalar(GROUND_SIZE / GRID_SPACING)
  texture.anisotropy = anisotropy
  return texture
}

/**
 * Draws the scene into the canvas, which CSS sizes to the window, and drives
 * the session from the frame loop.
 */
export function mountScene(
  canvas: HTMLCanvasElement,
  session: DriveSession,
  wheelRadius: number,
  heldControls: () => HeldControls,
): void {
  const renderer = new WebGLRenderer({ canvas, antialias: true })

  const scene = new Scene()
  scene.background = new Color(SKY)

  const sun = new DirectionalLight(0xfff4e5, 2.5)
  sun.position.set(30, 50, 20)
  scene.add(sun, new HemisphereLight(SKY, ASPHALT, 1.2))

  const ground = new Mesh(
    new PlaneGeometry(GROUND_SIZE, GROUND_SIZE),
    new MeshStandardMaterial({
      map: gridTexture(renderer.capabilities.getMaxAnisotropy()),
      roughness: 0.95,
    }),
  )
  ground.rotation.x = -Math.PI / 2
  scene.add(ground)

  const sedan = createSedan(wheelRadius)
  scene.add(sedan.car)

  const camera = new PerspectiveCamera(60, 1, 0.1, 5000)
  const nose = new Vector3()

  /** Keeps the camera behind the Sedan, level however the body pitches. */
  function follow() {
    const { position, quaternion } = sedan.car
    nose.set(0, 0, 1).applyQuaternion(quaternion).setY(0).normalize()
    camera.position.copy(position).addScaledVector(nose, -CAMERA_DISTANCE)
    camera.position.y += CAMERA_HEIGHT
    camera.lookAt(position.x, position.y + 0.5, position.z)
    // Moving by whole grid squares looks like endless ground.
    ground.position.x = Math.round(position.x / GRID_SPACING) * GRID_SPACING
    ground.position.z = Math.round(position.z / GRID_SPACING) * GRID_SPACING
  }

  function resize() {
    const { clientWidth, clientHeight } = canvas
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO))
    renderer.setSize(clientWidth, clientHeight, false)
    camera.aspect = clientWidth / clientHeight
    camera.updateProjectionMatrix()
  }
  window.addEventListener('resize', resize)
  resize()

  // The drive pauses while the tab is hidden: the next frame starts afresh.
  let lastTime: number | undefined
  document.addEventListener('visibilitychange', () => (lastTime = undefined))

  renderer.setAnimationLoop((time: number) => {
    const elapsed = lastTime === undefined ? 0 : (time - lastTime) / 1000
    lastTime = time
    sedan.update(session.advance(elapsed, heldControls()))
    follow()
    renderer.render(scene, camera)
  })
}
