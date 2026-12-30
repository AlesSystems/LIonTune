/**
 * What the player can tune, described once: each control's group, unit, limits and
 * how its value is shown. The tuned values are one flat record in SI units, and
 * the Setup the Sedan is built from follows from them.
 */
import { peakFigures } from './engine'
import { fromRpm, stockSetup, type Setup } from './setup'
import { createTurbo } from './turbo'

/** Plain JSON values, so that they can be stored as they are. */
export interface TunedValues {
  /** m³ */
  displacement: number
  /** rad/s */
  engineSpeedLimit: number
  /** Where the Torque curve peaks, in rad/s. */
  peakTorqueSpeed: number
  /** Pa */
  boostPressure: number
  /** s */
  turboLag: number
  /** s */
  throttleResponse: number
  /** 0 to 1 */
  powerDelivery: number
}

export type ControlId = keyof TunedValues
export type Group = 'Engine' | 'Turbo' | 'ECU'

export interface Control {
  id: ControlId
  group: Group
  label: string
  /** The unit of the value as shown. */
  unit: string
  /** The limits and the slider's step, as shown. The limits are apart from the values. */
  min: number
  max: number
  step: number
  /** How many decimals a value is shown and typed with. */
  decimals: number
  /** From the SI value to the shown one, and back. */
  show: (value: number) => number
  store: (shown: number) => number
  /** Why the control does nothing with these values, if it does nothing. */
  inactive?: (values: TunedValues) => string | undefined
}

/** Shown as it is stored, times this. */
const scaled = (factor: number) => ({
  show: (value: number) => value * factor,
  store: (shown: number) => shown / factor,
})
const inRpm = { show: (value: number) => (value * 30) / Math.PI, store: fromRpm }
/** 1 bar in Pa. */
const BAR = 100_000

/** In the order the Garage shows them, group by group. */
export const controls: readonly Control[] = [
  {
    id: 'displacement',
    group: 'Engine',
    label: 'Displacement',
    unit: 'L',
    min: 1,
    max: 4,
    step: 0.1,
    decimals: 1,
    ...scaled(1000),
  },
  {
    id: 'engineSpeedLimit',
    group: 'Engine',
    label: 'RPM limit',
    unit: 'RPM',
    min: 5000,
    max: 9000,
    step: 100,
    decimals: 0,
    ...inRpm,
  },
  {
    id: 'peakTorqueSpeed',
    group: 'Engine',
    label: 'Torque curve peak',
    unit: 'RPM',
    min: 2500,
    max: 5500,
    step: 100,
    decimals: 0,
    ...inRpm,
  },
  {
    id: 'boostPressure',
    group: 'Turbo',
    label: 'Boost',
    unit: 'bar',
    min: 0,
    max: 2,
    step: 0.05,
    decimals: 2,
    ...scaled(1 / BAR),
  },
  {
    id: 'turboLag',
    group: 'Turbo',
    label: 'Turbo lag',
    unit: 's',
    min: 0.1,
    max: 1.5,
    step: 0.05,
    decimals: 2,
    ...scaled(1),
    inactive: ({ boostPressure }) => (boostPressure > 0 ? undefined : 'Needs boost'),
  },
  {
    id: 'throttleResponse',
    group: 'ECU',
    label: 'Throttle response',
    unit: 's',
    min: 0.02,
    max: 0.6,
    step: 0.01,
    decimals: 2,
    ...scaled(1),
  },
  {
    id: 'powerDelivery',
    group: 'ECU',
    label: 'Power delivery',
    unit: '%',
    min: 30,
    max: 100,
    step: 1,
    decimals: 0,
    ...scaled(100),
  },
]

/** The point of the stock Torque curve with the most torque. */
const peakPoint = ({ torqueCurve }: Readonly<Setup>) =>
  torqueCurve.reduce((best, point) => (point.torque > best.torque ? point : best))
const stockPeakSpeed = peakPoint(stockSetup).speed

/** The tuned values a Setup holds, such as a Ready-made setup's. */
export const tunedValues = (setup: Readonly<Setup>): TunedValues => ({
  displacement: setup.displacement,
  engineSpeedLimit: setup.engineSpeedLimit,
  peakTorqueSpeed: peakPoint(setup).speed,
  boostPressure: setup.boostPressure,
  turboLag: setup.turboLag,
  throttleResponse: setup.throttleResponse,
  powerDelivery: setup.powerDelivery,
})

export const stockValues: Readonly<TunedValues> = Object.freeze(tunedValues(stockSetup))

/**
 * The full Setup with these values. `base` gives what has no control yet. The
 * Torque curve is always the stock one with its RPM axis scaled, so its peak
 * torque stays and a later peak gives more power.
 */
export function tunedSetup(
  values: Readonly<TunedValues>,
  base: Readonly<Setup> = stockSetup,
): Setup {
  const { peakTorqueSpeed, ...rest } = values
  const stretch = peakTorqueSpeed / stockPeakSpeed
  return {
    ...base,
    ...rest,
    torqueCurve: stockSetup.torqueCurve.map(({ speed, torque }) => ({
      speed: speed * stretch,
      torque,
    })),
  }
}

/** The nearest allowed values. One that is not a number becomes the stock one. */
export function allowedValues(values: Readonly<TunedValues>): TunedValues {
  const allowed = { ...values }
  for (const { id, min, max, store } of controls) {
    const value = values[id]
    allowed[id] = Number.isFinite(value)
      ? Math.min(store(max), Math.max(store(min), value))
      : stockValues[id]
  }
  return allowed
}

/** The engine's peak figures with these values. */
export function enginePeaks(values: Readonly<TunedValues>) {
  const setup = tunedSetup(values)
  return peakFigures(setup, createTurbo(setup).steady)
}
