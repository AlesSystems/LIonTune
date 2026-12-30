/**
 * The Garage model: the values the player has tuned, and the way they reach the
 * drive. It is outside React and the simulation, so that a change outlasts the
 * panel and may come before the drive has loaded.
 */
import {
  allowedValues,
  controls,
  enginePeaks,
  limitsOf,
  readyMadeSetups,
  stockValues,
  tunedSetup,
  tunedValues,
  type ControlId,
  type Drivetrain,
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

const controlOf = (id: ControlId) => controls.find((control) => control.id === id)!

/**
 * One control's new value, in SI units, as near to the one wanted as the other
 * values allow. It moves no other value, so a gear stops short of its neighbour.
 */
function nearest(values: Readonly<TunedValues>, id: ControlId, wanted: number | Drivetrain) {
  const control = controlOf(id)
  if (control.kind === 'choice') return { [id]: wanted }
  const [min, max] = limitsOf(control, values)
  const given = Number(wanted)
  const shown = Number.isFinite(given) ? given : control.show(Number(stockValues[control.id]))
  return { [id]: control.store(Math.min(max, Math.max(min, shown))) }
}

export function createGarage() {
  let drive: DriveSession | undefined
  const listeners = new Set<() => void>()

  const stateOf = (values: TunedValues): GarageState => ({
    values,
    picked: readyMadeSetups.find((choice) => same(values, tunedValues(choice.setup))),
    peaks: enginePeaks(values),
  })
  let state = stateOf(tunedValues(readyMadeSetups[0]!.setup))
  const setup = () => tunedSetup(state.values)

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
    /** One control's value: a number as shown, such as litres, or a choice. */
    set(id: ControlId, value: number | Drivetrain) {
      const control = controlOf(id)
      const rounded =
        control.kind === 'number' ? Number(Number(value).toFixed(control.decimals)) : value
      change(nearest(state.values, id, rounded))
    },
    /** Returns these controls to the Stock setup's values. */
    backToStock(ids: readonly ControlId[]) {
      const stock: Partial<TunedValues> = Object.fromEntries(ids.map((id) => [id, stockValues[id]]))
      const wanted = { ...state.values, ...stock }
      if (same(wanted, allowedValues(wanted))) return change(stock)
      // A gear whose neighbours are in the way goes only as near as they allow.
      let values = state.values
      for (const id of ids) {
        const control = controlOf(id)
        const target =
          control.kind === 'number' ? control.show(Number(stockValues[id])) : stockValues[id]
        values = { ...values, ...nearest(values, id, target as number | Drivetrain) }
      }
      change(values)
    },
    /** Loads a Ready-made setup, which Resets the Sedan. */
    pick(choice: ReadyMadeSetup) {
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
