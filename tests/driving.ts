/** Driving the Sedan in a test, through a Drive session. */
import {
  readyMadeSetups,
  STEP,
  type DriveSession,
  type HeldControls,
  type Snapshot,
} from '../src/simulation/driveSession'

export const none: HeldControls = {
  accelerate: false,
  brake: false,
  steerLeft: false,
  steerRight: false,
  handbrake: false,
  reset: false,
  shiftUp: false,
  shiftDown: false,
  switchMode: false,
}
export const accelerate: HeldControls = { ...none, accelerate: true }

export const now = (session: DriveSession) => session.advance(0, none).current
export const step = (session: DriveSession, held: HeldControls) =>
  session.advance(STEP, held).current

/** Holds the keys for a time and returns every snapshot, the first being the one before. */
export function record(session: DriveSession, held: HeldControls, seconds: number): Snapshot[] {
  // Read with the same keys, as releasing one would make holding it a new press.
  const snapshots = [session.advance(0, held).current]
  for (let i = 0; i < Math.round(seconds / STEP); i++) snapshots.push(step(session, held))
  return snapshots
}

/** The values of a Ready-made setup. */
export const named = (name: string) => readyMadeSetups.find((choice) => choice.name === name)!.setup

/** The gears it changes to over a run. */
export const gearChanges = (run: Snapshot[]) =>
  run.flatMap((after, i) => (i > 0 && run[i - 1]!.gear !== after.gear ? [after.gear] : []))
