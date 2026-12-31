import {
  NeutralToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from 'three'
import type { Drag } from '../input/mouse'
import {
  testingGround,
  type DriveSession,
  type HeldControls,
  type Snapshot,
} from '../simulation/driveSession'
import { createChaseView } from './chaseView'
import { createCockpitView } from './cockpitView'
import { castSedanShadows, createFog, createSunlight, EXPOSURE } from './ground/light'
import { createGroundShadow } from './groundShadow'
import { createLook } from './look'
import { createReflections } from './reflections'
import { createSedan } from './sedan'
import { createTestingGround } from './testingGround'
import type { View } from './view'

const MAX_PIXEL_RATIO = 2

/**
 * Draws the scene into the canvas, which CSS sizes to the window, and drives
 * the session from the frame loop. `onFrame` hears of every frame, with its
 * timestamp in ms.
 */
export function mountScene(
  canvas: HTMLCanvasElement,
  session: DriveSession,
  wheelRadius: number,
  heldControls: () => HeldControls,
  readDrag: () => Drag,
  onFrame: (time: number, current: Snapshot) => void,
) {
  const renderer = new WebGLRenderer({ canvas, antialias: true })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  renderer.toneMapping = NeutralToneMapping
  renderer.toneMappingExposure = EXPOSURE

  const scene = new Scene()
  scene.fog = createFog()

  const sunlight = createSunlight()
  scene.add(sunlight.sun, sunlight.sun.target, sunlight.fill)

  scene.add(createTestingGround(testingGround, renderer.capabilities.getMaxAnisotropy()))

  const sedan = createSedan(wheelRadius, createReflections(renderer))
  castSedanShadows(sedan.car)
  const shadow = createGroundShadow()
  scene.add(sedan.car, shadow.patch)

  const camera = new PerspectiveCamera(60, 1, 0.1, 5000)
  const chase = createChaseView(camera)
  const cockpit = createCockpitView(camera)
  let view: View = chase
  view.enter()
  const look = createLook()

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
    const frame = session.advance(elapsed, heldControls())
    sedan.update(frame)
    shadow.update(sedan.car)
    view.update(sedan.car, frame, elapsed, look.update(readDrag(), view.lookLimits, elapsed))
    sunlight.update(sedan.car.position, camera)
    renderer.render(scene, camera)
    onFrame(time, frame.current)
  })

  return {
    /** Between the Chase view and the Cockpit view. */
    switchView() {
      view = view === chase ? cockpit : chase
      view.enter()
    },
  }
}
