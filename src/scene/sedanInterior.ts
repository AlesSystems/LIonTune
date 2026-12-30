/**
 * The inside of the Sedan in simple shapes, in the body's frame: +Z is forwards
 * and +X is left, where the driver sits.
 */
import { type BufferGeometry, CylinderGeometry, Group, type Material, TorusGeometry } from 'three'
import { beam, box, merged, mirrored, type Point, quad } from './sedanParts'

/** The driver's place across the Sedan. */
const DRIVER = 0.36
/** The steering wheel's middle, and how far its column leans from level. */
const WHEEL_AT: Point = [DRIVER, 0.37, 0.4]
const WHEEL_LEAN = 0.35
const WHEEL_RADIUS = 0.17

/** A box turned about its own left-right axis. */
function leaning(width: number, height: number, length: number, lean: number, at: Point) {
  return box(width, height, length, [0, 0, 0]).rotateX(lean).translate(...at)
}

export function createSedanInterior() {
  const cabin: BufferGeometry[] = []
  const trim: BufferGeometry[] = []
  const seats: BufferGeometry[] = []
  const lining: BufferGeometry[] = []
  const bright: BufferGeometry[] = []

  // Floor and centre console.
  trim.push(box(1.44, 0.02, 1.86, [0, -0.228, -0.07]))
  cabin.push(box(0.22, 0.22, 1.05, [0, -0.12, 0.13]), box(0.2, 0.3, 0.16, [0, 0.05, 0.66]))
  trim.push(box(0.16, 0.02, 0.5, [0, -0.005, 0.2]))
  bright.push(beam([0, 0, 0.3], [0, 0.11, 0.27], 0.022), box(0.05, 0.05, 0.06, [0, 0.12, 0.27]))

  // Dashboard: a dark top under the screen, a face below it and a bright line.
  trim.push(box(1.45, 0.03, 0.21, [0, 0.414, 0.775]), box(1.45, 0.22, 0.08, [0, 0.08, 0.83]))
  cabin.push(box(1.45, 0.21, 0.2, [0, 0.295, 0.77]))
  bright.push(box(1.4, 0.012, 0.01, [0, 0.33, 0.666]))
  // Centre screen and vents.
  trim.push(box(0.26, 0.13, 0.02, [0, 0.32, 0.655]))
  for (const x of [-0.62, -0.19, 0.19, 0.62]) trim.push(box(0.1, 0.05, 0.02, [x, 0.36, 0.664]))

  // The instrument binnacle: a hood over two dials, with no readings yet.
  cabin.push(box(0.34, 0.022, 0.13, [DRIVER, 0.478, 0.645]))
  for (const side of [-1, 1]) {
    cabin.push(box(0.018, 0.09, 0.11, [DRIVER + side * 0.161, 0.43, 0.65]))
  }
  trim.push(box(0.305, 0.11, 0.02, [DRIVER, 0.415, 0.662]))
  for (const side of [-1, 1]) {
    const x = DRIVER + side * 0.075
    bright.push(
      new TorusGeometry(0.046, 0.004, 6, 28).translate(x, 0.418, 0.65),
      beam([x, 0.418, 0.649], [x - 0.028, 0.395, 0.649], 0.005),
    )
  }
  // The column behind the steering wheel.
  trim.push(beam(WHEEL_AT, [DRIVER, 0.27, 0.68], 0.06))

  // Doors and the pillars' inner covers.
  for (const side of [1, -1]) {
    const at = (p: Point): Point => (side === 1 ? p : mirrored(p))
    cabin.push(box(0.025, 0.5, 1.66, [side * 0.718, 0.14, -0.17]))
    trim.push(
      box(0.03, 0.05, 1.66, [side * 0.71, 0.395, -0.17]),
      box(0.09, 0.05, 0.6, [side * 0.675, 0.14, -0.1]),
      box(0.02, 0.16, 0.5, [side * 0.7, -0.09, 0.2]),
    )
    bright.push(
      box(0.012, 0.025, 0.11, [side * 0.7, 0.26, 0.2]),
      // The glass of the door mirror.
      box(0.14, 0.082, 0.008, [side * 0.99, 0.52, 0.607]),
    )
    // Joins the mirror to the door.
    trim.push(beam(at([0.8, 0.4, 0.7]), at([0.96, 0.49, 0.66]), 0.05))
    lining.push(
      // The pillar by the screen, and the rail along the roof.
      beam(at([0.768, 0.43, 0.95]), at([0.59, 0.885, 0.215]), 0.045),
      beam(at([0.59, 0.89, 0.215]), at([0.595, 0.915, -0.28]), 0.035),
      beam(at([0.595, 0.915, -0.28]), at([0.585, 0.878, -0.87]), 0.035),
    )
    cabin.push(beam(at([0.775, 0.42, -0.24]), at([0.595, 0.915, -0.28]), 0.04))
  }

  // Front seats, leaning back, and the bench behind them.
  for (const x of [DRIVER, -DRIVER]) {
    seats.push(
      box(0.46, 0.13, 0.5, [x, -0.1, -0.24]),
      leaning(0.46, 0.6, 0.12, -0.24, [x, 0.21, -0.52]),
      box(0.2, 0.13, 0.08, [x, 0.62, -0.62]),
    )
    for (const side of [-1, 1]) {
      // The bolsters.
      seats.push(
        box(0.07, 0.09, 0.48, [x + side * 0.215, -0.04, -0.24]),
        leaning(0.07, 0.5, 0.15, -0.24, [x + side * 0.215, 0.18, -0.49]),
      )
      trim.push(beam([x + side * 0.06, 0.46, -0.58], [x + side * 0.06, 0.57, -0.608], 0.015))
    }
  }
  seats.push(
    box(1.34, 0.15, 0.34, [0, -0.11, -0.84]),
    leaning(1.34, 0.56, 0.1, -0.28, [0, 0.19, -0.95]),
  )

  // Roof lining, just under the roof.
  const run = [[0.21, 0.89], [-0.14, 0.945], [-0.45, 0.95], [-0.68, 0.937], [-0.87, 0.897]]
  for (let i = 1; i < run.length; i++) {
    const [z0, y0] = run[i - 1] as [number, number]
    const [z1, y1] = run[i] as [number, number]
    for (const [inner, outer] of [[0, 0.59], [-0.59, 0]] as const) {
      const height = (x: number, y: number) => y - (x === 0 ? 0.006 : 0.036)
      // Faces downwards.
      lining.push(
        quad(
          [inner, height(inner, y0), z0],
          [inner, height(inner, y1), z1],
          [outer, height(outer, y1), z1],
          [outer, height(outer, y0), z0],
        ),
      )
    }
  }
  // Rear-view mirror.
  trim.push(
    box(0.16, 0.05, 0.025, [0, 0.828, 0.27]),
    beam([0, 0.845, 0.275], [0, 0.885, 0.23], 0.015),
  )

  return { cabin, trim, seats, lining, bright }
}

/**
 * The node `steering_wheel`, which turns about its own Z axis: forwards down
 * the column.
 */
export function createSteeringWheel(rim: Material, marks: Material): Group {
  const spoke = (to: Point) => beam([0, 0, 0], to, 0.03)
  const wheel = new Group()
  wheel.name = 'steering_wheel'
  wheel.position.set(...WHEEL_AT)
  wheel.rotation.x = WHEEL_LEAN
  wheel.add(
    merged(
      'steering_rim',
      [
        new TorusGeometry(WHEEL_RADIUS, 0.019, 10, 48),
        spoke([WHEEL_RADIUS, 0, 0]),
        spoke([-WHEEL_RADIUS, 0, 0]),
        spoke([0, -WHEEL_RADIUS, 0]),
        new CylinderGeometry(0.052, 0.052, 0.04, 24).rotateX(Math.PI / 2),
      ],
      rim,
    ),
    // A mark at twelve o'clock and a badge, which show how far it has turned.
    merged(
      'steering_marks',
      [
        box(0.022, 0.04, 0.042, [0, WHEEL_RADIUS, 0]),
        box(0.045, 0.012, 0.01, [0, 0, -0.022]),
      ],
      marks,
    ),
  )
  return wheel
}
