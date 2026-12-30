/** Seamless textures made in code, all from fixed seeds. */
import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
} from 'three'
import { random } from './random'

/** A square that repeats, with mipmaps so that fine detail fades with distance. */
function tiled(
  size: number,
  data: Uint8Array<ArrayBuffer>,
  format: typeof RedFormat | typeof RGBAFormat,
  anisotropy: number,
) {
  const texture = new DataTexture(data, size, size, format)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.magFilter = LinearFilter
  texture.minFilter = LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = anisotropy
  texture.needsUpdate = true
  return texture
}

/**
 * Value noise that wraps, stretched to 0..1: `cells` lattice cells across,
 * summed over octaves that each have twice the cells.
 */
function fbm(size: number, cells: number, octaves: number, seed: number) {
  const out = new Float32Array(size * size)
  const rng = random(seed)
  let weight = 1
  for (let o = 0; o < octaves; o++, weight *= 0.55) {
    const n = cells << o
    const lattice = Float32Array.from({ length: n * n }, () => rng())
    const at = (i: number, j: number) => lattice[(j % n) * n + (i % n)]!
    for (let y = 0; y < size; y++) {
      const fy = (y * n) / size
      const y0 = Math.floor(fy)
      // Smoothed, so that the lattice does not show as creases.
      const ty = (fy - y0) ** 2 * (3 - 2 * (fy - y0))
      for (let x = 0; x < size; x++) {
        const fx = (x * n) / size
        const x0 = Math.floor(fx)
        const tx = (fx - x0) ** 2 * (3 - 2 * (fx - x0))
        const low = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx
        const high = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx
        out[y * size + x]! += weight * (low + (high - low) * ty)
      }
    }
  }
  let min = Infinity
  let max = -Infinity
  for (const v of out) {
    min = Math.min(min, v)
    max = Math.max(max, v)
  }
  return out.map((v) => (v - min) / (max - min))
}

/** Four unrelated noises, one in each channel. The last is much finer. */
export function noiseTexture(anisotropy: number) {
  const size = 256
  const data = new Uint8Array(size * size * 4)
  for (let channel = 0; channel < 4; channel++) {
    const values = fbm(size, channel === 3 ? 16 : 4, 5, 11 + channel)
    values.forEach((v, i) => (data[i * 4 + channel] = Math.round(v * 255)))
  }
  return tiled(size, data, RGBAFormat, anisotropy)
}

/** Aggregate: small light and dark stones in binder, with grit. Averages about a half. */
export function grainTexture(anisotropy: number) {
  const size = 512
  const rng = random(5)
  const stones = new Float32Array(size * size).fill(0.5)
  for (let s = 0; s < 9000; s++) {
    const [cx, cy] = [rng() * size, rng() * size]
    const radius = rng.between(0.9, 2.8)
    // A few more light stones than dark.
    const tone = rng() < 0.55 ? rng.between(0.66, 0.95) : rng.between(0.12, 0.34)
    for (let y = Math.floor(cy - radius); y <= cy + radius; y++) {
      for (let x = Math.floor(cx - radius); x <= cx + radius; x++) {
        if ((x - cx) ** 2 + (y - cy) ** 2 > radius ** 2) continue
        stones[((y + size) % size) * size + ((x + size) % size)] = tone
      }
    }
  }
  const data = new Uint8Array(size * size)
  stones.forEach((tone, i) => {
    data[i] = Math.round(Math.min(1, Math.max(0, tone + (rng() - 0.5) * 0.16)) * 255)
  })
  return tiled(size, data, RedFormat, anisotropy)
}

/** Thin wandering cracks, sealed with tar: bright where the tar is. */
export function crackTexture(anisotropy: number) {
  const size = 1024
  const rng = random(23)
  const data = new Uint8Array(size * size)
  const wrap = (v: number) => ((v % size) + size) % size
  // One pixel, with a fainter one beside and below to soften the line.
  const dot = (x: number, y: number) => {
    for (const [dx, dy, tar] of [[0, 0, 255], [1, 0, 150], [0, 1, 150]] as const) {
      const i = wrap(Math.round(y) + dy) * size + wrap(Math.round(x) + dx)
      data[i] = Math.max(data[i]!, tar)
    }
  }
  for (let c = 0; c < 26; c++) {
    let [x, y] = [rng() * size, rng() * size]
    // Mostly along the paving, else across it.
    let heading = (rng() < 0.6 ? Math.PI / 2 : 0) + rng.between(-0.3, 0.3)
    const length = rng.between(60, 280)
    for (let i = 0; i < length; i++) {
      heading += rng.between(-0.28, 0.28)
      x += Math.cos(heading)
      y += Math.sin(heading)
      dot(x, y)
    }
  }
  return tiled(size, data, RedFormat, anisotropy)
}
