import {
  BackSide,
  Color,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  PMREMGenerator,
  Scene,
  SphereGeometry,
  type Texture,
  type WebGLRenderer,
} from 'three'
import { HORIZON } from './ground/light'
import { ZENITH } from './ground/sky'

/**
 * A sky over dark ground, made in code, for the Sedan's paint, glass and metal
 * to mirror. It is brightest at the horizon, which draws a line along the body.
 */
export function createReflections(renderer: WebGLRenderer): Texture {
  const horizon = new Color(HORIZON)
  const bands = [
    [-1, new Color(0x3c3b38)],
    [-0.04, new Color(0x75726a)],
    [0.04, horizon.clone().lerp(new Color(0xffffff), 0.45)],
    [0.45, new Color(ZENITH).lerp(horizon, 0.4)],
    [1, new Color(ZENITH)],
  ] as const
  const sphere = new SphereGeometry(10, 32, 48)
  const colour = new Color()
  const colours: number[] = []
  const position = sphere.getAttribute('position')
  for (let i = 0; i < position.count; i++) {
    const height = position.getY(i) / 10
    const next = Math.max(1, bands.findIndex(([at]) => at >= height))
    const [from, below] = bands[next - 1]!
    const [to, above] = bands[next]!
    colour.copy(below).lerp(above, (height - from) / (to - from))
    colours.push(colour.r, colour.g, colour.b)
  }
  sphere.setAttribute('color', new Float32BufferAttribute(colours, 3))

  const scene = new Scene()
  const dome = new MeshBasicMaterial({ vertexColors: true, side: BackSide })
  scene.add(new Mesh(sphere, dome))
  const pmrem = new PMREMGenerator(renderer)
  const reflections = pmrem.fromScene(scene, 0.02).texture
  pmrem.dispose()
  sphere.dispose()
  dome.dispose()
  return reflections
}
