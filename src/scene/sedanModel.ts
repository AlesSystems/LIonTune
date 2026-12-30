/**
 * The Sedan's shape, as the node layout that sedan.ts drives:
 *
 *   car > body > steering_wheel
 *   car > hub_* > steer_* > camber_* > caliper_*, spin_* > tyre_*, rim_*
 *
 * A model file with the same node names could take its place.
 */
import {
  Color,
  Group,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  type Texture,
} from 'three'
import { createSedanBody } from './sedanBody'
import { createWheelParts } from './sedanWheel'

export const CORNERS = ['fl', 'fr', 'rl', 'rr'] as const

/** `reflections` is what the paint, glass and metal mirror. */
export function createSedanModel(wheelRadius: number, reflections: Texture): Group {
  const shiny = (color: number, metalness: number, roughness: number) =>
    new MeshStandardMaterial({ color, metalness, roughness, envMap: reflections })
  const matt = (color: number) => new MeshStandardMaterial({ color, roughness: 0.85 })
  const lamp = (color: number, glow: number) =>
    new MeshStandardMaterial({
      color,
      emissive: new Color(color),
      emissiveIntensity: glow,
      roughness: 0.2,
      envMap: reflections,
    })

  const body = createSedanBody({
    paint: new MeshPhysicalMaterial({
      color: 0x10307a,
      metalness: 0.35,
      roughness: 0.45,
      clearcoat: 1,
      clearcoatRoughness: 0.1,
      envMap: reflections,
      envMapIntensity: 0.7,
    }),
    trim: matt(0x0d0e10),
    glass: new MeshStandardMaterial({
      color: 0x0a1118,
      metalness: 0.6,
      roughness: 0.05,
      envMap: reflections,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
    }),
    bright: shiny(0xc9ced6, 0.9, 0.25),
    headlight: lamp(0xe8eef5, 0.35),
    tailLight: lamp(0xa30d12, 0.45),
    cabin: matt(0x565b66),
    seats: matt(0x75604e),
    // Faces down, where little light reaches, so it glows a little.
    lining: new MeshStandardMaterial({ color: 0xa9a8a4, emissive: 0x24211e, roughness: 0.85 }),
  })

  const car = new Group()
  car.name = 'car'
  car.add(body)

  const wheelMaterials = {
    rubber: matt(0x121315),
    alloy: shiny(0xb9bec6, 0.85, 0.3),
    caliper: new MeshStandardMaterial({ color: 0xb02318, roughness: 0.45 }),
  }
  CORNERS.forEach((corner, i) => {
    const node = (name: string, parent: Group) => {
      const group = new Group()
      group.name = `${name}_${corner}`
      parent.add(group)
      return group
    }
    const hub = node('hub', car)
    const camber = node('camber', node('steer', hub))
    const spin = node('spin', camber)
    const parts = createWheelParts(wheelRadius, i % 2 === 0 ? 1 : -1, wheelMaterials)
    parts.tyre.name = `tyre_${corner}`
    parts.rim.name = `rim_${corner}`
    parts.caliper.name = `caliper_${corner}`
    spin.add(...parts.spinning.children)
    camber.add(parts.caliper)
  })
  return car
}
