import { CanvasTexture, Mesh, MeshBasicMaterial, type Object3D, PlaneGeometry, Vector3 } from 'three'

const WIDTH = 2.5
const LENGTH = 5.4
/** Pixels per metre of the drawn shadow. */
const DETAIL = 40
/** The shadow's middle lies this far behind the centre of gravity, in m. */
const BEHIND = 0.08
/** Just above the ground, in m. */
const LIFT = 0.012
/** Light, as the sun's own shadow lies beside it. */
const OPACITY = 0.55

/** A soft dark patch under the Sedan, which anchors it to the ground. */
export function createGroundShadow() {
  const tile = document.createElement('canvas')
  tile.width = WIDTH * DETAIL
  tile.height = LENGTH * DETAIL
  const pen = tile.getContext('2d')!
  pen.filter = 'blur(9px)'
  pen.fillStyle = 'rgba(0, 0, 0, 0.62)'
  pen.beginPath()
  pen.roundRect(0.33 * DETAIL, 0.38 * DETAIL, (WIDTH - 0.66) * DETAIL, (LENGTH - 0.76) * DETAIL, 20)
  pen.fill()

  const geometry = new PlaneGeometry(WIDTH, LENGTH).rotateX(-Math.PI / 2)
  const patch = new Mesh(
    geometry,
    new MeshBasicMaterial({
      map: new CanvasTexture(tile),
      opacity: OPACITY,
      transparent: true,
      depthWrite: false,
    }),
  )
  const nose = new Vector3()

  /** Puts the shadow flat on the ground, turned the way the Sedan heads. */
  function update(car: Object3D) {
    nose.set(0, 0, 1).applyQuaternion(car.quaternion)
    patch.rotation.y = Math.atan2(nose.x, nose.z)
    patch.position.set(
      car.position.x - Math.sin(patch.rotation.y) * BEHIND,
      LIFT,
      car.position.z - Math.cos(patch.rotation.y) * BEHIND,
    )
  }

  return { patch, update }
}
