/**
 * The sky, its clouds and two ranges of hills, in one draw call that follows
 * the camera.
 */
import {
  BackSide,
  Color,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  type Texture,
} from 'three'
import { HORIZON, SUN_DIRECTION } from './light'

export const ZENITH = 0x4677bd

const VERTEX = /* glsl */ `
varying vec3 vDirection;
void main() {
  vDirection = position;
  // Turned with the camera but not moved with it, and at the far plane, so that
  // everything else is in front.
  vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = clip.xyww;
}`

const FRAGMENT = /* glsl */ `
uniform sampler2D uNoise;
uniform vec3 uSun, uZenith, uHorizon, uGlow, uCloudLit, uCloudShade, uHillFar, uHillNear;
uniform float uGlowStrength, uCover;
varying vec3 vDirection;

/**
 * The height of a range of hills at a bearing of 0..1. It repeats a whole
 * number of times round, so that it meets itself behind.
 */
float ridge(float u, float row, float repeats) {
  float big = textureLod(uNoise, vec2(u * repeats, row), 0.0).r;
  float small = textureLod(uNoise, vec2(u * repeats * 5.0, row + 0.31), 1.0).g;
  return big * 0.82 + small * 0.18;
}

void main() {
  vec3 d = normalize(vDirection);
  float up = max(d.y, 0.0);
  vec3 colour = mix(uHorizon, uZenith, pow(smoothstep(0.0, 0.62, up), 0.62));

  float facing = max(dot(d, uSun), 0.0);
  colour = mix(colour, uGlow, uGlowStrength * (0.45 * pow(facing, 6.0) + 0.55 * pow(facing, 40.0)));
  colour += uGlow * uGlowStrength * (pow(facing, 900.0) * 0.7 + smoothstep(0.99955, 0.99975, facing) * 0.6);

  vec2 at = d.xz / (up + 0.16);
  at.x *= 0.7;
  float shape = texture2D(uNoise, at * 0.11).r * 0.66 + texture2D(uNoise, at * 0.37 + 0.3).g * 0.27
    + texture2D(uNoise, at * 1.1).a * 0.07;
  float edge = 1.0 - uCover;
  float cloud = smoothstep(edge * 0.75 + 0.12, edge * 0.75 + 0.38, shape) * smoothstep(0.015, 0.16, up);
  float thick = texture2D(uNoise, at * 0.23 + 0.7).b;
  vec3 cloudColour = mix(uCloudShade, uCloudLit, clamp(thick * 1.5 - 0.25 + 0.5 * pow(facing, 4.0), 0.0, 1.0));
  colour = mix(colour, cloudColour, cloud * 0.92);

  // Two ranges of hills, each sinking into haze at its foot. The bearing jumps
  // behind, so nothing here may take its screen derivative.
  float u = atan(d.x, d.z) / 6.2831853;
  float soft = fwidth(d.y) + 1e-4;
  float far = 0.012 + 0.052 * pow(ridge(u, 0.13, 3.0), 1.6);
  float near = 0.004 + 0.034 * pow(ridge(u, 0.67, 5.0), 1.8);
  vec3 farColour = mix(uHorizon, uHillFar, smoothstep(0.0, far, d.y) * 0.55 + 0.45);
  colour = mix(colour, farColour, 1.0 - smoothstep(far - soft, far + soft, d.y));
  vec3 nearColour = mix(uHorizon, uHillNear, smoothstep(0.0, 0.03, d.y) * 0.7 + 0.12);
  colour = mix(colour, nearColour, 1.0 - smoothstep(near - soft, near + soft, d.y));
  colour = mix(uHorizon, colour, smoothstep(-0.001, 0.009, d.y));

  gl_FragColor = vec4(colour, 1.0);
  #include <colorspace_fragment>
  // A grain of noise hides the bands of the gradient. Without sin, which loses
  // precision at large numbers on some GPUs.
  vec3 q = fract(gl_FragCoord.xyx * 0.1031);
  q += dot(q, q.yzx + 33.33);
  gl_FragColor.rgb += (fract((q.x + q.y) * q.z) - 0.5) / 255.0;
}`

/** `noise` shapes the clouds and hills. */
export function createSky(noise: Texture) {
  const colour = (hex: number) => ({ value: new Color(hex) })
  const material = new ShaderMaterial({
    uniforms: {
      uNoise: { value: noise },
      uSun: { value: SUN_DIRECTION },
      uZenith: colour(ZENITH),
      uHorizon: colour(HORIZON),
      uGlow: colour(0xffd29a),
      uGlowStrength: { value: 0.75 },
      uCloudLit: colour(0xfff0dc),
      uCloudShade: colour(0xb4b6c6),
      uCover: { value: 0.45 },
      uHillFar: colour(0x98a5b6),
      uHillNear: colour(0x728280),
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    side: BackSide,
    depthWrite: false,
    // The horizon must be the haze's colour exactly, so no tone mapping.
    toneMapped: false,
  })
  const mesh = new Mesh(new SphereGeometry(10, 32, 16), material)
  mesh.frustumCulled = false
  // After the solid things, to shade only what they leave open.
  mesh.renderOrder = 10
  return mesh
}
