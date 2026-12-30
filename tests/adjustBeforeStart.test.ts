/**
 * An adjustment before the first step gives the drive that a fresh one with those
 * values gives, so nothing that follows from a value is left as it was.
 */
import { expect, test } from 'vitest'
import { createGarage, type Garage } from '../src/garage/garage'
import {
  controls,
  createDriveSession,
  stockSetup,
  testingGround,
  type ControlId,
  type Drivetrain,
  type HeldControls,
  type Setup,
  type Snapshot,
} from '../src/simulation/driveSession'
import { accelerate, none, record } from './driving'

type Change = [ControlId, number | Drivetrain]

/** With these, no control is inactive. */
const START: Change[] = [
  ['boostPressure', 1],
  ['drivetrain', 'AWD'],
]

/** Every control at each end. */
const ENDS = controls.flatMap((control): Change[] =>
  control.kind === 'choice'
    ? [[control.id, 'FWD'], [control.id, 'RWD']]
    : [[control.id, control.min], [control.id, control.max]],
)

const set = (garage: Garage, changes: Change[]) => {
  for (const [id, shown] of changes) garage.set(id, shown)
}

/** Pulls away, turns and brakes, adjusted before the first step or built that way. */
async function drive(change: Change, adjusted: boolean, fixed: Partial<Setup>) {
  const garage = createGarage()
  set(garage, adjusted ? START : [...START, change])
  const session = await createDriveSession({ ...garage.setup(), ...fixed }, testingGround)
  if (adjusted) {
    set(garage, [change])
    session.adjust({ ...garage.setup(), ...fixed })
  }
  const phases: [HeldControls, number][] = [
    [accelerate, 1.5],
    [{ ...accelerate, steerLeft: true }, 0.5],
    [{ ...none, brake: true }, 0.4],
  ]
  // A tenth of a second apart, as a difference doesn't go away again. Not the
  // first of each, which in the very first is from before the adjustment.
  const run = phases
    .flatMap(([held, seconds]) => record(session, held, seconds).slice(1))
    .filter((_, i) => i % 12 === 11)
  return { run, garage }
}

/**
 * The car stays where it is when the weight moves, so its centre of gravity, where
 * the drive is measured, starts this far from a fresh one's.
 */
const without = (run: Snapshot[], moved: number) =>
  run.map((s) => ({ ...s, position: { ...s.position, z: s.position.z - moved } }))

/**
 * The same to rounding. The physics keeps positions in single precision, so a
 * start from another place differs a little.
 */
function expectClose(a: unknown, b: unknown) {
  if (typeof a === 'number') {
    expect(Math.abs(a - (b as number))).toBeLessThan(1e-2 + 1e-4 * Math.abs(a))
  } else if (typeof a === 'object' && a !== null) {
    for (const [key, value] of Object.entries(a)) {
      expectClose(value, (b as Record<string, unknown>)[key])
    }
  } else expect(a).toBe(b)
}

async function expectFresh(change: Change, fixed: Partial<Setup> = {}) {
  const [adjusted, fresh] = [await drive(change, true, fixed), await drive(change, false, fixed)]
  const share = adjusted.garage.state().values.frontWeightShare
  const moved = stockSetup.wheelbase * (share - stockSetup.frontWeightShare)
  if (moved === 0) expect(adjusted.run).toEqual(fresh.run)
  else expectClose(without(adjusted.run, moved), fresh.run)
}

test.each(ENDS)('%s adjusted to %s before the start is a fresh drive', async (id, value) => {
  await expectFresh([id, value])
})

// The shell only shows where it touches the ground, which it does with the centre
// of gravity this low.
test.each([35, 65])('the shell moves with the weight to %d% front', async (share) => {
  await expectFresh(['frontWeightShare', share], { cgHeight: 0.12 })
})
