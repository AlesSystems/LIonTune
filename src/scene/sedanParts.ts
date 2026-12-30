/** Small helpers for building the Sedan's parts from triangles. */
import {
  BoxGeometry,
  BufferGeometry,
  Float32BufferAttribute,
  type Material,
  Mesh,
  Quaternion,
  Vector3,
} from 'three'
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/** A point as x (to the left), y (up) and z (forwards). */
export type Point = [number, number, number]

/** Flat triangles facing the side from which their corners run anticlockwise. */
export function triangles(corners: readonly Point[]): BufferGeometry {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(corners.flat(), 3))
  geometry.computeVertexNormals()
  return geometry
}

/** A panel with four corners, in order round its edge. */
export const quad = (a: Point, b: Point, c: Point, d: Point) => triangles([a, b, c, a, c, d])

/** The same point on the other side of the Sedan. */
export const mirrored = ([x, y, z]: Point): Point => [-x, y, z]

export function box(width: number, height: number, length: number, at: Point): BufferGeometry {
  return new BoxGeometry(width, height, length).translate(...at)
}

/** A square bar from one point to another. */
export function beam(from: Point, to: Point, thickness: number): BufferGeometry {
  const start = new Vector3(...from)
  const along = new Vector3(...to).sub(start)
  const bar = new BoxGeometry(thickness, thickness, along.length())
  bar.applyQuaternion(
    new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), along.clone().normalize()),
  )
  const middle = start.addScaledVector(along, 0.5)
  return bar.translate(middle.x, middle.y, middle.z)
}

/** Rounds off the shading where faces meet at less than about 40 degrees. */
export const smoothed = (geometry: BufferGeometry) => toCreasedNormals(geometry, 0.7)

/** One mesh, and so one draw call, out of all the parts in one material. */
export function merged(name: string, parts: BufferGeometry[], material: Material): Mesh {
  // Merging needs the same attributes on every part.
  const alike = parts.map((part) => {
    const flat = part.index ? part.toNonIndexed() : part
    flat.deleteAttribute('uv')
    return flat
  })
  const mesh = new Mesh(mergeGeometries(alike), material)
  mesh.name = name
  return mesh
}
