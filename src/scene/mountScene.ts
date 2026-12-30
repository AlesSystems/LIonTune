import {
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  WebGLRenderer,
} from 'three'

const SKY = 0x8ec5ee
const ASPHALT = 0x6e7073
const MAX_PIXEL_RATIO = 2

/** Draws the scene into the canvas, which CSS sizes to the window. */
export function mountScene(canvas: HTMLCanvasElement): void {
  const renderer = new WebGLRenderer({ canvas, antialias: true })

  const scene = new Scene()
  scene.background = new Color(SKY)

  const sun = new DirectionalLight(0xfff4e5, 2.5)
  sun.position.set(30, 50, 20)
  scene.add(sun, new HemisphereLight(SKY, ASPHALT, 1.2))

  const ground = new Mesh(
    new PlaneGeometry(4000, 4000),
    new MeshStandardMaterial({ color: ASPHALT, roughness: 0.95 }),
  )
  ground.rotation.x = -Math.PI / 2
  scene.add(ground)

  const camera = new PerspectiveCamera(60, 1, 0.1, 5000)
  camera.position.set(0, 3, -8)
  camera.lookAt(0, 1, 8)

  function resize() {
    const { clientWidth, clientHeight } = canvas
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO))
    renderer.setSize(clientWidth, clientHeight, false)
    camera.aspect = clientWidth / clientHeight
    camera.updateProjectionMatrix()
  }
  window.addEventListener('resize', resize)
  resize()

  renderer.setAnimationLoop(() => renderer.render(scene, camera))
}
