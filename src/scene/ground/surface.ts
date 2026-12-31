/**
 * The flat ground and all its straight paint. The layout says what each cell
 * is; the shader gives each kind its look, sampling textures by world position
 * so that nothing stretches or jumps from cell to cell.
 */
import { Color, Mesh, MeshStandardMaterial, Vector4 } from 'three'
import type { Area, TestingGround } from '../../simulation/driveSession'
import { groundGeometry, PAINT } from './layout'
import { crackTexture, grainTexture, noiseTexture } from './textures'

/** The asphalt's average colour. */
const ASPHALT = 0x70706e

// A kind is the same all over a triangle, so sampling a texture inside a branch
// on it is safe. Screen derivatives are still taken once, before any branch.
const FRAGMENT = /* glsl */ `
uniform sampler2D uNoise, uGrain, uCrack;
uniform vec4 uStraight, uArea; // minX, minZ, maxX, maxZ
uniform vec3 uAsphalt, uPaint, uFaint, uGrassDark, uGrassLight, uDry, uGravel, uDirt;
varying float vKind;
varying vec4 vStripe;
varying vec2 vWorld;

// Without sin, which loses precision far from the origin on some GPUs.
float hash(vec2 p) {
  vec3 q = fract(p.xyx * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float outside(vec4 r, vec2 p) {
  return length(max(max(r.xy - p, p - r.zw), 0.0));
}

/** A thin line at d = 0, fading rather than flickering once below a pixel. */
float thin(float d, float width, float pixel) {
  return (1.0 - smoothstep(width * 0.5 - pixel, width * 0.5 + pixel, abs(d))) * min(1.0, width / pixel);
}

vec3 asphalt(vec2 p, vec2 pixel) {
  // Stones at two sizes, then slow changes of tone. Unrelated scales hide the repeats.
  float stones = texture2D(uGrain, p / 2.6).r;
  float coarse = texture2D(uGrain, p.yx / 9.7 + 0.37).r;
  float broad = texture2D(uNoise, p / 173.0).r;
  float mid = texture2D(uNoise, vec2(p.y, -p.x) / 61.0 + 0.21).g;
  float tone = 1.0 + (stones - 0.5) * 0.62 + (coarse - 0.5) * 0.14 + (broad - 0.5) * 0.3 + (mid - 0.5) * 0.18;
  vec3 colour = uAsphalt * tone;

  // The Straight was paved in lanes 5 m wide, each on another day, with their
  // seams clear of the centre line.
  if (p.x > uStraight.x && p.x < uStraight.z) {
    float lane = floor((p.x + 2.5) / 5.0);
    colour *= 0.95 + 0.09 * hash(vec2(lane, 3.0));
    colour *= 1.0 - 0.24 * thin(mod(p.x, 5.0) - 2.5, 0.045, pixel.x);
  }

  // Repair patches: a darker rectangle in a few of the 5 by 31 m plots.
  vec2 size = vec2(5.0, 31.0);
  vec2 plot = floor(p / size);
  if (hash(plot) > 0.93) {
    vec2 q = p - plot * size;
    vec2 low = vec2(0.3 + hash(plot + 1.7) * 1.2, 2.0 + hash(plot + 3.1) * 14.0);
    vec2 high = low + vec2(1.4 + hash(plot + 5.3) * 1.9, 2.5 + hash(plot + 7.9) * 9.0);
    vec2 d = min(q - low, high - q);
    float patched = smoothstep(-pixel.x, pixel.x, d.x) * smoothstep(-pixel.y, pixel.y, d.y);
    // The sealed joint around it.
    float rim = patched * (1.0 - smoothstep(0.03, 0.09, min(d.x, d.y))) * min(1.0, 0.07 / pixel.x);
    colour *= 1.0 - patched * (0.17 + 0.05 * (stones - 0.5)) - rim * 0.22;
  }

  // Sealed cracks, only in some places.
  float cracked = smoothstep(0.5, 0.66, texture2D(uNoise, p / 97.0 + 0.63).b);
  colour *= 1.0 - 0.5 * cracked * texture2D(uCrack, p / 29.0).r;
  return colour;
}

/** Grass, with a mown verge and a gravel shoulder. 'edge' is the way to the asphalt. */
vec3 grass(vec2 p, vec2 pixel, float edge) {
  float broad = texture2D(uNoise, p / 137.0).g;
  // Two unrelated scales, one turned, so that no repeat shows from above.
  float mid = 0.5 * (texture2D(uNoise, p / 31.0 + 0.4).r + texture2D(uNoise, mat2(0.8, 0.6, -0.6, 0.8) * p / 53.0).g);
  float fine = texture2D(uNoise, p / 4.3).a;
  float blade = texture2D(uGrain, p / 1.9).r;
  vec3 colour = mix(uGrassDark, uGrassLight, smoothstep(0.3, 0.7, mid * 0.6 + broad * 0.4));
  float dry = smoothstep(0.58, 0.82, texture2D(uNoise, p / 71.0 + 0.17).b * 0.8 + fine * 0.2);
  colour = mix(colour, uDry, dry * 0.75);
  float close = 1.0 - smoothstep(0.05, 0.5, pixel.x + pixel.y);
  colour *= 1.0 + (fine - 0.5) * 0.45 * close + (blade - 0.5) * 0.25;

  // Mown bands 6 m long across the Straight, near the asphalt, to show speed.
  float mown = 1.0 - smoothstep(13.0, 19.0, edge);
  float wave = sin(p.y * 3.14159 / 6.0);
  float band = clamp(wave / max(pixel.y * 0.52, 0.02), -1.0, 1.0) * (1.0 - smoothstep(2.0, 6.0, pixel.y));
  colour *= 1.0 + mown * band * 0.12;
  colour = mix(colour, colour * vec3(1.06, 1.08, 0.98), mown);

  // The gravel shoulder, with a ragged outer edge and dirt where it thins.
  float ragged = edge + (texture2D(uNoise, p / 3.1).r - 0.5) * 1.3 + (blade - 0.5) * 0.35;
  float shoulder = 1.0 - smoothstep(0.95, 1.75, ragged);
  float stones = texture2D(uGrain, p / 1.3).r;
  vec3 gravel = mix(uGravel, uDirt, smoothstep(0.35, 1.3, ragged)) * (1.0 + (stones - 0.5) * 0.9);
  return mix(colour, gravel, shoulder);
}

vec3 groundColour() {
  vec2 p = vWorld;
  // The size of a pixel on the ground, never zero.
  vec2 pixel = max(fwidth(p), 1e-4);
  // The kinds, from the layout: 0 asphalt, 1 paint, 2 faint paint, 3 grass.
  if (vKind > 2.5) return grass(p, pixel, min(outside(uStraight, p), outside(uArea, p)));
  vec3 road = asphalt(p, pixel);
  if (vKind < 0.5) return road;

  // Worn paint: thin in places, showing the stones, with chipped edges.
  float wear = texture2D(uNoise, p / 2.3).a;
  float speckle = texture2D(uGrain, p / 2.6).r;
  vec2 d = min(p - vStripe.xy, vStripe.zw - p);
  // The chips fade out before they drop below a pixel.
  float near = clamp(1.5 - max(pixel.x, pixel.y) * 25.0, 0.0, 1.0);
  float chipped = near * (1.0 - smoothstep(0.0, 0.015, min(d.x, d.y) - (speckle - 0.35) * 0.06 - (wear - 0.5) * 0.03));
  if (vKind > 1.5) return mix(mix(road, uFaint, 0.55 + 0.3 * wear), road, chipped);
  float cover = 1.0 - 0.14 * smoothstep(0.6, 0.9, wear) - 0.2 * smoothstep(0.72, 0.92, speckle);
  vec3 paint = mix(road, uPaint * (0.93 + 0.14 * wear), cover);
  return mix(paint, road, chipped * 0.85);
}
`

/** `noise` is shared with the sky. */
export function createSurface(
  ground: TestingGround,
  anisotropy: number,
  noise = noiseTexture(anisotropy),
) {
  const corners = (a: Area) => new Vector4(a.minX, a.minZ, a.maxX, a.maxZ)
  const colour = (hex: number) => ({ value: new Color(hex) })
  const uniforms = {
    uNoise: { value: noise },
    uGrain: { value: grainTexture(anisotropy) },
    uCrack: { value: crackTexture(anisotropy) },
    uStraight: { value: corners(ground.straight) },
    uArea: { value: corners(ground.handlingArea) },
    uAsphalt: colour(ASPHALT),
    uPaint: colour(PAINT),
    uFaint: colour(0xa9a89f),
    uGrassDark: colour(0x4f6634),
    uGrassLight: colour(0x788a46),
    uDry: colour(0xa2945c),
    uGravel: colour(0x8d8578),
    uDirt: colour(0x857253),
  }
  const material = new MeshStandardMaterial({ roughness: 0.96 })
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute float kind;
attribute vec4 stripe;
varying float vKind;
varying vec4 vStripe;
varying vec2 vWorld;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vKind = kind;
vStripe = stripe;
vWorld = (modelMatrix * vec4(transformed, 1.0)).xz;`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT}`)
      .replace('#include <color_fragment>', 'diffuseColor.rgb = groundColour();')
  }
  const mesh = new Mesh(groundGeometry(ground), material)
  mesh.receiveShadow = true
  return mesh
}
