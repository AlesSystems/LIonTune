export interface Vector3 {
  x: number
  y: number
  z: number
}

export interface Quaternion extends Vector3 {
  w: number
}

export const vector = (x: number, y: number, z: number): Vector3 => ({ x, y, z })
export const add = (a: Vector3, b: Vector3) => vector(a.x + b.x, a.y + b.y, a.z + b.z)
export const scale = (a: Vector3, s: number) => vector(a.x * s, a.y * s, a.z * s)
export const dot = (a: Vector3, b: Vector3) => a.x * b.x + a.y * b.y + a.z * b.z
export const cross = (a: Vector3, b: Vector3) =>
  vector(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x)
export const length = (a: Vector3) => Math.hypot(a.x, a.y, a.z)

export function rotate(q: Quaternion, v: Vector3): Vector3 {
  const t = scale(cross(q, v), 2)
  return add(add(v, scale(t, q.w)), cross(q, t))
}
