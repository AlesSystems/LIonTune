/**
 * The Garage model: the values the player has tuned, and the way they reach the
 * drive. It is outside React and the simulation, so that a change outlasts the
 * panel and may come before the drive has loaded.
 */
import {
  allowedValues,
  controls,
  enginePeaks,
  readyMadeSetups,
  stockValues,
  tunedSetup,
  tunedValues,
  type ControlId,
  type DriveSession,
  type PeakFigures,
  type ReadyMadeSetup,
  type TunedValues,
} from '../simulation/driveSession'

export interface GarageState {
  /** In SI units. */
  values: Readonly<TunedValues>
  /** The Ready-made setup whose values these still are, if any. */
  picked: ReadyMadeSetup | undefined
  /** At the engine, with these values. */
  peaks: PeakFigures
}

const same = (a: Readonly<TunedValues>, b: Readonly<TunedValues>) =>
  controls.every(({ id }) => a[id] === b[id])

export function createGarage() {
  /** The last one picked. It also gives what has no control yet, such as the driven wheels. */
  let base = readyMadeSetups[0]!
  let drive: DriveSession | undefined
  const listeners = new Set<() => void>()

  const stateOf = (values: TunedValues): GarageState => ({
    values,
    picked: same(values, tunedValues(base.setup)) ? base : undefined,
    peaks: enginePeaks(values),
  })
  let state = stateOf(tunedValues(base.setup))
  const setup = () => tunedSetup(state.values, base.setup)

  function show(values: TunedValues) {
    state = stateOf(values)
    listeners.forEach((listener) => listener())
  }

  /** A Live adjustment to the nearest allowed values. */
  function change(changes: Partial<TunedValues>) {
    const values = allowedValues({ ...state.values, ...changes })
    if (same(values, state.values)) return
    show(values)
    drive?.adjust(setup())
  }

  return {
    /** A new object after each change, and the same one until then. */
    state: () => state,
    /** The Setup being driven. */
    setup,
    /** Calls `listener` after each change. Returns a function that stops it. */
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    /** One control's value, as shown, such as litres. */
    set(id: ControlId, shown: number) {
      const control = controls.find((control) => control.id === id)!
      change({ [id]: control.store(Number(shown.toFixed(control.decimals))) })
    },
    /** Returns these controls to the Stock setup's values. */
    backToStock(ids: readonly ControlId[]) {
      change(Object.fromEntries(ids.map((id) => [id, stockValues[id]])))
    },
    /** Loads a Ready-made setup, which Resets the Sedan. */
    pick(choice: ReadyMadeSetup) {
      base = choice
      show(tunedValues(choice.setup))
      drive?.changeSetup(setup())
    },
    /** Once the drive has loaded. */
    connect(session: DriveSession) {
      drive = session
      session.changeSetup(setup())
    },
  }
}

export type Garage = ReturnType<typeof createGarage>
