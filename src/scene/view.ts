import type { Object3D } from 'three'
import type { Frame } from '../simulation/driveSession'
import type { Angles, LookLimits } from './look'

/** A way of placing the camera. */
export interface View {
  readonly lookLimits: LookLimits
  /** Called when the view is switched to. */
  enter(): void
  /** Called every frame, with the seconds since the last one. */
  update(car: Object3D, frame: Frame, elapsed: number, look: Readonly<Angles>): void
}
