// node --experimental-strip-types art/sedan/check.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Box3, Matrix4, Quaternion, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { stockSetup as stock } from '../../src/simulation/setup.ts'

const file = readFileSync(new URL('../../public/models/concept-01.glb', import.meta.url))
assert.equal(file.toString('ascii', 0, 4), 'glTF')
assert.equal(file.readUInt32LE(4), 2)
assert.equal(file.readUInt32LE(8), file.length)
const json = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12)))
assert.equal(json.buffers.length, 1)
assert.equal(json.buffers[0].uri, undefined, 'External geometry')
const coated = json.materials.filter((material) => material.extensions?.KHR_materials_clearcoat)
assert.equal(coated.length, 1, 'Reserve physical clearcoat for the paint')
assert(coated[0].extensions.KHR_materials_clearcoat.clearcoatFactor > 0)
assert(json.images?.length, 'Missing badge texture')
for (const image of json.images) {
  assert(!image.uri && json.bufferViews[image.bufferView]?.byteLength, 'Expected embedded image')
}

// Node has no bitmap decoder. Let GLTFLoader resolve the real embedded bytes,
// but leave pixel decoding and visual inspection to the browser preview.
globalThis.self = globalThis
const images = []
globalThis.createImageBitmap = async (blob) => {
  images.push(blob)
  return { width: 1, height: 1 }
}
const data = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)
const { scene } = await new GLTFLoader().parseAsync(data, '')
assert(images.length && images.every((blob) => blob.size > 0), 'No image bytes reached the loader')

function child(parent, name) {
  const part = parent.children.find((item) => item.name === name)
  assert(part, `Missing ${name} under ${parent.name || 'scene'}`)
  return part
}

function near(value, expected, label, tolerance = 0.0001) {
  assert(Math.abs(value - expected) < tolerance, `${label}: expected ${expected}, got ${value}`)
}

const bounds = (part) => new Box3().setFromObject(part, true)
const position = (part) => part.getWorldPosition(new Vector3())
const orientation = (part) => part.getWorldQuaternion(new Quaternion())
const car = child(scene, 'car')
const body = child(car, 'body')
const wheel = child(body, 'steering_wheel')
assert(car.matrix.equals(new Matrix4()), 'Expected an identity transform at the centre of gravity')
assert(position(wheel).x > 0, 'Steering wheel belongs on the left (+X)')
const column = new Vector3(0, 0, 1).applyQuaternion(orientation(wheel))
near(column.y, -Math.sin(0.35), 'Steering column slope')
near(column.z, Math.cos(0.35), 'Steering column direction')
wheel.rotation.z = -1
near(new Vector3(0, 0, 1).applyQuaternion(orientation(wheel)).distanceTo(column), 0, 'Column axis')
const box = bounds(body)
near(box.getCenter(new Vector3()).x, 0, 'Body centreline', 0.01)
near(box.max.z, 2.25, 'Nose including trim', 0.05)
near(box.min.z, -2.41, 'Tail including trim', 0.05)
const clearance = box.min.y + stock.cgHeight
assert(clearance > 0 && clearance < stock.wheelRadius, 'Body clearance outside the stock envelope')

let triangles = 0
car.traverse((part) => {
  if (!part.isMesh) return
  const { index, attributes } = part.geometry
  for (const attr of [attributes.position, attributes.normal]) {
    assert(attr.array.every(Number.isFinite), `Invalid geometry in ${part.name}`)
  }
  triangles += (index ?? attributes.position).count / 3
})

const eyeSide = position(wheel)
body.position.y += 0.02
near(position(wheel).y - eyeSide.y, 0.02, 'Steering wheel follows the body')
for (const corner of ['fl', 'fr', 'rl', 'rr']) {
  const side = corner.endsWith('l') ? 1 : -1
  const front = corner.startsWith('f')
  const axle = stock.wheelbase * ((front ? 1 : 0) - stock.frontWeightShare)
  const centre = new Vector3(side * stock.trackWidth / 2, stock.wheelRadius - stock.cgHeight, axle)
  const get = (parent, name) => child(parent, name + '_' + corner)
  const hub = get(car, 'hub')
  const steer = get(hub, 'steer')
  const camber = get(steer, 'camber')
  const caliper = get(camber, 'caliper')
  const spin = get(camber, 'spin')
  const tyre = get(spin, 'tyre')
  const disc = get(spin, 'disc')
  const spokes = get(spin, 'spokes')
  get(spin, 'rim')

  near(position(hub).distanceTo(centre), 0, hub.name)
  near(orientation(spin).angleTo(new Quaternion()), 0, spin.name)
  const rubber = bounds(tyre)
  near(rubber.getCenter(new Vector3()).distanceTo(centre), 0, tyre.name)
  near(rubber.min.y, -stock.cgHeight, 'Tyre contact')
  near(rubber.max.x - rubber.min.x, 0.205, 'Tyre section')
  near(rubber.max.z - rubber.min.z, 2 * stock.wheelRadius, 'Tyre diameter')
  assert((bounds(spokes).getCenter(new Vector3()).x - centre.x) * side > 0, 'Spokes face inward')
  tyre.scale.x *= 1.1
  near(bounds(tyre).getSize(new Vector3()).x, rubber.getSize(new Vector3()).x * 1.1, 'Tyre width')

  steer.rotation.y = front ? stock.maxSteerAngle : 0
  camber.rotation.z = side * 0.05
  const axleDirection = new Vector3(1, 0, 0).applyQuaternion(orientation(spin))
  near(axleDirection.y, side * Math.sin(0.05), 'Mirrored camber')
  near(Math.atan2(-axleDirection.z, axleDirection.x), steer.rotation.y, 'Steering axis')
  const brake = orientation(caliper)
  const before = orientation(disc)
  spin.rotation.x = Math.PI / 2
  near(orientation(caliper).angleTo(brake), 0, 'Caliper must not spin')
  near(orientation(disc).angleTo(before), Math.PI / 2, 'Disc spin')
  near(position(spin).distanceTo(centre), 0, 'Fixed wheel centre')
}
console.log({ bytes: file.length, triangles, images: images.length, clearanceMm: Math.round(clearance * 1000) })
