/**
 * What the player can tune, described once: each control's group, unit, limits and
 * how its value is shown. The tuned values are one flat record in SI units, and
 * the Setup the Sedan is built from follows from them.
 */
import { BAR, peakFigures } from './engine'
import { fromRpm, stockSetup, type Drivetrain, type Setup } from './setup'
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
  /** The gear ratios, each shorter than the next: a larger number is a shorter gear. */
  gear1: number
  gear2: number
  gear3: number
  gear4: number
  gear5: number
  finalDrive: number
  drivetrain: Drivetrain
  /** 0 to 1, to the front */
  torqueSplit: number
  /** 0 to 1 */
  differentialLock: number
  /** Peak grip coefficient of the tyres. */
  peakGrip: number
  /** Brake torque of all four wheels together at full pedal, in N·m. */
  brakeTorque: number
  /** Share of the brake torque on the front wheels, 0 to 1. */
  brakeFrontShare: number
  dragCoefficient: number
  /** kg */
  mass: number
  /** Share of the weight on the front wheels at rest, 0 to 1. */
  frontWeightShare: number
}

export type ControlId = keyof TunedValues
/** The controls set with a number. */
export type NumberId = Exclude<ControlId, 'drivetrain'>
export type Group =
  | 'Engine'
  | 'Turbo'
  | 'ECU'
  | 'Transmission'
  | 'Drivetrain'
  | 'Tyres'
  | 'Brakes'
  | 'Aerodynamics'
  | 'Weight'

interface Described {
  group: Group
  label: string
  /** Why the control does nothing with these values, if it does nothing. */
  inactive?: (values: TunedValues) => string | undefined
}

export interface NumberControl extends Described {
  kind: 'number'
  id: NumberId
  /** The unit of the value as shown, or nothing for a ratio. */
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
  /** Narrower limits that follow from the other values, as shown. */
  limits?: (values: TunedValues) => readonly [number, number]
}

/** One of a few, such as the driven wheels. */
export interface ChoiceControl extends Described {
  kind: 'choice'
  id: 'drivetrain'
  options: readonly Drivetrain[]
}

export type Control = NumberControl | ChoiceControl

/** The least two neighbouring gear ratios are apart. */
export const GEAR_GAP = 0.05
const GEAR_MIN = 0.5
const GEAR_MAX = 5
/** More than rounding can put a sum or difference of two ratios out by. */
const ROUNDING = 1e-9
/** Takes off what rounding adds, so that 2.1 - 0.05 is 2.05. */
const tidy = (ratio: number) => Math.round(ratio * 1e9) / 1e9

/** From 1st up. */
const gears = ['gear1', 'gear2', 'gear3', 'gear4', 'gear5'] as const

/** Shown as it is stored, times this. */
const scaled = (factor: number) => ({
  show: (value: number) => value * factor,
  store: (shown: number) => shown / factor,
})
const inRpm = { show: (value: number) => (value * 30) / Math.PI, store: fromRpm }
const asPercent = { unit: '%', step: 1, decimals: 0, ...scaled(100) }
const asRatio = { kind: 'number', unit: '', decimals: 2, ...scaled(1) } as const

/** The Stock setup's drag coefficient. With its drag area it fixes the frontal area. */
const STOCK_DRAG = 0.3

/** A gear stops short of its neighbours, so that the gears stay in order. */
const gearControl = (id: (typeof gears)[number], i: number): NumberControl => ({
  ...asRatio,
  id,
  group: 'Transmission',
  label: `${['1st', '2nd', '3rd', '4th', '5th'][i]} gear`,
  min: GEAR_MIN,
  max: GEAR_MAX,
  step: 0.01,
  limits: (values) => {
    const [shorter, longer] = [gears[i - 1], gears[i + 1]]
    return [
      longer ? tidy(values[longer] + GEAR_GAP) : GEAR_MIN,
      shorter ? tidy(values[shorter] - GEAR_GAP) : GEAR_MAX,
    ]
  },
})

/** In the order the Garage shows them, group by group. */
export const controls: readonly Control[] = [
  {
    kind: 'number',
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
    kind: 'number',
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
    kind: 'number',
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
    kind: 'number',
    id: 'boostPressure',
    group: 'Turbo',
    label: 'Boost',
    unit: 'bar',
    min: 0,
    max: 2,
    step: 0.05,
    decimals: 2,
    // Not by a factor of 1 / BAR, whose rounding would store 1 bar as just under it.
    show: (value) => value / BAR,
    store: (shown) => shown * BAR,
  },
  {
    kind: 'number',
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
    kind: 'number',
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
    kind: 'number',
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
  ...gears.map(gearControl),
  {
    ...asRatio,
    id: 'finalDrive',
    group: 'Transmission',
    label: 'Final drive',
    min: 2.5,
    max: 6,
    step: 0.05,
  },
  {
    kind: 'choice',
    id: 'drivetrain',
    group: 'Drivetrain',
    label: 'Driven wheels',
    options: ['FWD', 'RWD', 'AWD'],
  },
  {
    kind: 'number',
    id: 'torqueSplit',
    group: 'Drivetrain',
    label: 'Torque split, front',
    min: 10,
    max: 90,
    ...asPercent,
    inactive: ({ drivetrain }) => (drivetrain === 'AWD' ? undefined : 'Needs AWD'),
  },
  {
    kind: 'number',
    id: 'differentialLock',
    group: 'Drivetrain',
    label: 'Differential lock',
    min: 0,
    max: 100,
    ...asPercent,
  },
  {
    ...asRatio,
    id: 'peakGrip',
    group: 'Tyres',
    label: 'Grip',
    min: 0.6,
    // Above this, a heavy Sedan can be rolled over by steering from side to side.
    max: 1.2,
    step: 0.01,
  },
  {
    kind: 'number',
    id: 'brakeTorque',
    group: 'Brakes',
    label: 'Force',
    unit: '%',
    min: 50,
    max: 200,
    step: 1,
    decimals: 0,
    // Of the stock torque. By the ratio, so that 100% is exactly it.
    show: (value) => (value / stockSetup.brakeTorque) * 100,
    store: (shown) => (shown / 100) * stockSetup.brakeTorque,
  },
  {
    kind: 'number',
    id: 'brakeFrontShare',
    group: 'Brakes',
    label: 'Front share',
    min: 40,
    max: 90,
    ...asPercent,
  },
  {
    ...asRatio,
    id: 'dragCoefficient',
    group: 'Aerodynamics',
    label: 'Drag coefficient',
    min: 0.2,
    max: 0.5,
    step: 0.01,
  },
  {
    kind: 'number',
    id: 'mass',
    group: 'Weight',
    label: 'Mass',
    unit: 'kg',
    min: 900,
    max: 2500,
    step: 10,
    decimals: 0,
    ...scaled(1),
  },
  {
    kind: 'number',
    id: 'frontWeightShare',
    group: 'Weight',
    label: 'Front share',
    min: 35,
    max: 65,
    ...asPercent,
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
  gear1: setup.gearRatios[0]!,
  gear2: setup.gearRatios[1]!,
  gear3: setup.gearRatios[2]!,
  gear4: setup.gearRatios[3]!,
  gear5: setup.gearRatios[4]!,
  finalDrive: setup.finalDrive,
  drivetrain: setup.drivetrain,
  torqueSplit: setup.torqueSplit,
  differentialLock: setup.differentialLock,
  peakGrip: setup.peakGrip,
  brakeTorque: setup.brakeTorque,
  brakeFrontShare: setup.brakeFrontShare,
  dragCoefficient: (setup.dragArea / stockSetup.dragArea) * STOCK_DRAG,
  mass: setup.mass,
  frontWeightShare: setup.frontWeightShare,
})

export const stockValues: Readonly<TunedValues> = Object.freeze(tunedValues(stockSetup))

/**
 * The full Setup with these values, on top of the Stock setup. The Torque curve is
 * always the stock one with its RPM axis scaled, so its peak torque stays and a
 * later peak gives more power. The frontal area is fixed, so the drag area follows
 * the drag coefficient.
 */
export function tunedSetup(values: Readonly<TunedValues>): Setup {
  const { peakTorqueSpeed, gear1, gear2, gear3, gear4, gear5, dragCoefficient, ...rest } = values
  const stretch = peakTorqueSpeed / stockPeakSpeed
  return {
    ...stockSetup,
    ...rest,
    // By the ratio, so that the stock coefficient gives exactly the stock area.
    dragArea: (dragCoefficient / STOCK_DRAG) * stockSetup.dragArea,
    gearRatios: [gear1, gear2, gear3, gear4, gear5],
    torqueCurve: stockSetup.torqueCurve.map(({ speed, torque }) => ({
      speed: speed * stretch,
      torque,
    })),
  }
}

/** The limits of a control with these values, as shown. */
export const limitsOf = (control: NumberControl, values: Readonly<TunedValues>) =>
  control.limits?.(values) ?? ([control.min, control.max] as const)

/**
 * Puts gears that are out of order or too close back in order, and leaves gears
 * that aren't as they are. A gear too short for the one below it is made longer;
 * if that leaves no room above the longest ratio allowed, the lower gears are
 * made shorter.
 */
function spaceGears(values: TunedValues) {
  for (let i = 1; i < gears.length; i++) {
    const most = values[gears[i - 1]!] - GEAR_GAP
    if (values[gears[i]!] > most + ROUNDING) values[gears[i]!] = tidy(most)
  }
  values.gear5 = Math.max(GEAR_MIN, values.gear5)
  for (let i = gears.length - 2; i >= 0; i--) {
    const least = values[gears[i + 1]!] + GEAR_GAP
    if (values[gears[i]!] < least - ROUNDING) values[gears[i]!] = tidy(least)
  }
}

/** The nearest allowed values. One that can't be a value becomes the stock one. */
export function allowedValues(values: Readonly<TunedValues>): TunedValues {
  const allowed = { ...values }
  for (const control of controls) {
    if (control.kind === 'choice') {
      const { id, options } = control
      if (!options.includes(values[id])) allowed[id] = stockValues[id]
      continue
    }
    const { id, min, max, store } = control
    const value = values[id]
    allowed[id] = Number.isFinite(value)
      ? Math.min(store(max), Math.max(store(min), value))
      : stockValues[id]
  }
  spaceGears(allowed)
  return allowed
}

/** The engine's peak figures with these values. */
export function enginePeaks(values: Readonly<TunedValues>) {
  const setup = tunedSetup(values)
  return peakFigures(setup, createTurbo(setup).steady)
}
