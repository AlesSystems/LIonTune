import type { Object3D } from 'three'
import type { Frame } from '../simulation/driveSession'

/** A way of placing the camera. */
export interface View {
  /** Called every frame, with the seconds since the last one. */
  update(car: Object3D, frame: Frame, elapsed: number): void
}
