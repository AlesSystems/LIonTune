import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const canvas = document.querySelector('canvas')
const byId = (id) => document.getElementById(id)
const radians = THREE.MathUtils.degToRad

// Keep the glTF origin at the centre of gravity. +X is left and +Z is forward.
function inspectRig(scene) {
  function child(parent, name) {
    const node = parent.children.find((part) => part.name === name)
    if (!node) throw new Error(`Missing ${name} under ${parent.name || 'scene'}`)
    return node
  }
  const car = child(scene, 'car')
  const body = child(car, 'body')
  const bodyY = body.position.y
  const wheel = child(body, 'steering_wheel')
  const corners = ['fl', 'fr', 'rl', 'rr'].map((corner) => {
    const part = (parent, name) => child(parent, name + '_' + corner)
    const hub = part(car, 'hub')
    const steer = part(hub, 'steer')
    const camber = part(steer, 'camber')
    part(camber, 'caliper')
    const spin = part(camber, 'spin')
    for (const name of ['rim', 'spokes', 'disc']) part(spin, name)
    const tyre = part(spin, 'tyre')
    return { hub, steer, camber, spin, tyre, scaleX: tyre.scale.x }
  })

  function pose() {
    const read = (id) => byId(id).valueAsNumber
    const angle = radians(read('steer'))
    body.position.y = bodyY + read('height') / 1000
    // Same steering-wheel ratio as sedan.ts. Each slider inspects a transform
    // in isolation, so both front hubs use the same angle.
    wheel.rotation.z = -angle * 8
    for (const [i, corner] of corners.entries()) {
      corner.steer.rotation.y = i < 2 ? angle : 0
      corner.camber.rotation.z = (i % 2 ? 1 : -1) * radians(read('camber'))
      corner.spin.rotation.x = radians(read('spin'))
      corner.tyre.scale.x = corner.scaleX * read('width') / 100
    }
    for (const input of document.querySelectorAll('input')) {
      const unit = { width: '%', height: ' mm' }[input.id] ?? '°'
      const value = input.value + unit
      input.setAttribute('aria-valuetext', value)
      document.querySelector(`output[for="${input.id}"]`).value = value
    }
  }
  return { body, corners, pose }
}

// Layered soft penumbra under the floor pan and a compact patch per tyre.
function contactShadow(corners) {
  const tile = document.createElement('canvas')
  tile.width = 512
  tile.height = 768
  const pen = tile.getContext('2d')
  pen.translate(256, 384)
  pen.scale(128, 128)
  function patch(x, z, width, length, blur, opacity) {
    pen.filter = `blur(${blur}px)`
    pen.fillStyle = `rgba(12, 19, 30, ${opacity})`
    pen.beginPath()
    pen.roundRect(x - width / 2, z - length / 2, width, length, width * 0.26)
    pen.fill()
  }
  patch(0, -0.08, 1.94, 4.61, 26, 0.36)
  patch(0, -0.08, 1.7, 4.12, 14, 0.74)
  for (const { hub } of corners) {
    patch(hub.position.x, hub.position.z, 0.26, 0.39, 3, 0.96)
  }
  const material = new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(tile), transparent: true, depthWrite: false, toneMapped: false,
  })
  const floor = new THREE.Scene()
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(4, 6), material)
  plane.rotation.x = -Math.PI / 2
  plane.position.y = -0.5
  floor.add(plane)
  return floor
}

function studio(renderer, scene) {
  const room = new RoomEnvironment()
  const pmrem = new THREE.PMREMGenerator(renderer)
  scene.environment = pmrem.fromScene(room, 0.04).texture
  scene.environmentIntensity = 0.7
  room.dispose()
  pmrem.dispose()

  renderer.toneMapping = THREE.NeutralToneMapping
  renderer.shadowMap.enabled = true
  const key = new THREE.DirectionalLight(0xfffaf3, 1.65)
  key.position.set(4, 9, 5)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, far: 16 })
  key.shadow.normalBias = 0.004
  key.shadow.radius = 3
  const rim = new THREE.DirectionalLight(0xdce9ff, 1.05)
  rim.position.set(-3, 3, -4)
  scene.add(key, rim)
  // r188 includes shadow draws in renderer.info. Save the running subtotal
  // at the end of the depth pass, before drawing any of the model's colours.
  const depthPass = { calls: 0, triangles: 0 }
  scene.traverse((part) => {
    if (!part.isMesh || part.material.transparent) return
    part.castShadow = part.receiveShadow = true
    part.onAfterShadow = () => Object.assign(depthPass, renderer.info.render)
  })
  return depthPass
}

async function start() {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
  const startTime = performance.now()
  const { scene: model } = await new GLTFLoader().loadAsync('/models/concept-01.glb')
  byId('load').textContent = Math.round(performance.now() - startTime) + ' ms'
  const { body, corners, pose } = inspectRig(model)
  const scene = new THREE.Scene()
  scene.add(model)
  const floor = contactShadow(corners)
  const depthPass = studio(renderer, scene)

  const camera = new THREE.PerspectiveCamera(26, 1, 0.02, 60)
  const orbit = new OrbitControls(camera, canvas)
  orbit.enablePan = false
  orbit.maxPolarAngle = Math.PI / 2 + 0.04
  orbit.minDistance = 1.7
  orbit.maxDistance = 40
  orbit.autoRotateSpeed = 1.6
  const views = document.querySelectorAll('[data-view]')

  function render() {
    // Rendering the model resets renderer.info, excluding the floor.
    renderer.autoClear = true
    renderer.render(floor, camera)
    renderer.autoClear = false
    renderer.render(scene, camera)
    const { triangles, calls } = renderer.info.render
    byId('triangles').textContent = (triangles - depthPass.triangles).toLocaleString('en-US')
    byId('calls').textContent = calls - depthPass.calls
  }

  function rotate(enabled) {
    orbit.autoRotate = enabled
    byId('orbit').setAttribute('aria-pressed', enabled)
    let last = performance.now()
    renderer.setAnimationLoop(enabled ? (now) => {
      orbit.update(Math.min((now - last) / 1000, 0.1))
      last = now
    } : null)
  }

  function select(name) {
    for (const button of views) button.setAttribute('aria-pressed', button.dataset.view === name)
  }

  function show(name) {
    rotate(false)
    orbit.enabled = name !== 'cockpit'
    canvas.classList.toggle('fixed', !orbit.enabled)
    if (orbit.enabled) {
      // Narrow lenses keep the elevations close to orthographic.
      const hero = name === 'hero'
      const end = name === 'front' || name === 'rear'
      orbit.target.set(0, hero ? 0.12 : 0.21, -0.08)
      camera.fov = hero ? 22 : 12
      const frameHeight = Math.max(hero ? 2.72 : 2.14, (end ? 3.2 : 5.6) / camera.aspect)
      const distance = frameHeight / (2 * Math.tan(radians(camera.fov / 2)))
      const yaw = { hero: 43, side: 90, front: 0, rear: 180 }[name]
      camera.position.setFromSphericalCoords(distance, radians(hero ? 83 : 89), radians(yaw))
      camera.position.add(orbit.target)
    } else {
      // Same eye position, pitch and field of view as cockpitView.ts.
      camera.fov = 62
      camera.position.set(0.36, 0.72 + body.position.y, -0.2)
      camera.rotation.set(radians(-6), Math.PI, 0, 'YXZ')
    }
    camera.updateProjectionMatrix()
    select(name)
    if (!orbit.enabled || !orbit.update()) render()
  }

  function resize() {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false)
    camera.aspect = canvas.clientWidth / canvas.clientHeight
    camera.updateProjectionMatrix()
    const preset = document.querySelector('[data-view][aria-pressed=true]')
    if (preset) show(preset.dataset.view)
    else render()
  }

  for (const button of views) button.onclick = () => show(button.dataset.view)
  byId('orbit').onclick = () => {
    if (!orbit.autoRotate) show('hero')
    select(null)
    rotate(!orbit.autoRotate)
  }
  orbit.addEventListener('change', render)
  orbit.addEventListener('start', () => { select(null); rotate(false) })
  byId('controls').oninput = () => {
    pose()
    if (orbit.enabled) render()
    else show('cockpit')
  }
  byId('restore').onclick = () => {
    document.querySelector('form').reset()
    pose()
    show('hero')
  }
  pose()
  select('hero')
  resize()
  window.addEventListener('resize', resize)
  byId('status').hidden = true
  byId('views').disabled = byId('controls').disabled = false
}

start().catch((error) => {
  byId('status').textContent = error instanceof SyntaxError
    ? 'Could not read the model. Check that public/models/concept-01.glb exists.'
    : 'Could not open Concept 01. ' + error.message
  console.error(error)
})
