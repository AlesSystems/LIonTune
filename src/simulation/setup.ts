export interface TorquePoint {
  /** rad/s */
  speed: number
  /** N·m for each m³ of displacement. */
  torque: number
}

/** rad/s */
export const fromRpm = (rpm: number) => (rpm * Math.PI) / 30

export type Drivetrain = 'FWD' | 'RWD' | 'AWD'

/** The Sedan's values, in SI units. Every one of them changes how it drives. */
export interface Setup {
  /** kg */
  mass: number
  /** m³ */
  displacement: number
  /**
   * The engine's torque at full throttle for each m³ of displacement, in N·m,
   * by engine speed in rad/s. It is linear between the points and level below
   * the first. Past the last it carries on along the last section, down to no
   * torque.
   */
  torqueCurve: readonly TorquePoint[]
  /** Where the engine cuts, in rad/s. */
  engineSpeedLimit: number
  /** The engine never turns slower than this, in rad/s. */
  idleSpeed: number
  /** The engine speed the slipping clutch holds at full throttle when pulling away, in rad/s. */
  launchSpeed: number
  /** kg·m² */
  engineInertia: number
  /**
   * Torque that resists the engine with the pedal released, at the engine speed
   * limit, in N·m for each m³ of displacement. It falls to zero at idle.
   */
  engineBraking: number
  /** How quickly the engine follows the pedal: a first-order time constant in s. */
  throttleResponse: number
  /**
   * The most the turbo raises the pressure above atmosphere, in Pa. 100,000 Pa,
   * which is 1 bar, doubles the engine's torque. 0 means no turbo.
   */
  boostPressure: number
  /**
   * How late boost arrives, in s. It is the first-order time constant with which
   * boost follows the pedal and the engine speed, and each second of it also
   * raises the engine speed for full boost by 2,000 RPM, from 2,000 RPM at none.
   * Boost starts at half the full-boost speed. At 0 boost is immediate.
   */
  turboLag: number
  /** From 1st up. */
  gearRatios: readonly number[]
  reverseRatio: number
  finalDrive: number
  /** How long a change of gear takes, with no drive, in s. */
  shiftTime: number
  /**
   * Share of the engine's torque allowed in 1st, above 0 and up to 1. 2nd gets halfway
   * between it and all of it, and the other gears all of it.
   */
  powerDelivery: number
  /** Which wheels the engine drives: the front, the rear or all four. */
  drivetrain: Drivetrain
  /** Torque split: the share of drive torque sent to the front in AWD, 0 to 1. */
  torqueSplit: number
  /** Differential lock of every driven axle, from 0, open, to 1, locked. */
  differentialLock: number
  /** Share of engine torque lost before the wheels, 0 to 1, for each drivetrain. */
  drivetrainLoss: Readonly<Record<Drivetrain, number>>
  /** Peak grip coefficient of the tyres. */
  peakGrip: number
  /**
   * The front tyres' sideways grip as a share of peakGrip, 0 to 1. Below 1 the
   * front runs wide first at the limit, as with narrower front tyres.
   */
  frontCorneringGrip: number
  /** Slip ratio at which a tyre reaches Peak grip. */
  peakSlipRatio: number
  /** Slip angle at which a tyre reaches Peak grip, in radians. */
  peakSlipAngle: number
  /** Pacejka-like shape factor, between 1 and 2. Higher loses more grip when sliding. */
  tyreShape: number
  /** m/s */
  reverseTopSpeed: number
  /** Share of the weight on the front wheels at rest, 0 to 1. */
  frontWeightShare: number
  /** m */
  wheelbase: number
  /** Distance between the left and right wheels, in m. */
  trackWidth: number
  /**
   * Radii of gyration in m. The mass times each one squared is the inertia
   * about one axis: left (pitch), up (yaw) and forward (roll).
   */
  pitchGyration: number
  yawGyration: number
  rollGyration: number
  /**
   * Steering angle at full lock, in radians, for a wheel midway between the
   * front two. The inner wheel turns further and the outer less. It is the same
   * at any speed.
   */
  maxSteerAngle: number
  /** Centre of gravity height at rest, in m. */
  cgHeight: number
  /** Drag coefficient × frontal area, in m². */
  dragArea: number
  rollingResistance: number
  /** Per wheel, N/m. */
  frontSpringRate: number
  rearSpringRate: number
  /** Per wheel, N·s/m. */
  frontDamperRate: number
  rearDamperRate: number
  /** m */
  wheelRadius: number
  /** Spin inertia of one wheel, in kg·m². */
  wheelInertia: number
  /** Brake torque of all four wheels together at full pedal, in N·m. */
  brakeTorque: number
  /** Share of the brake torque on the front wheels, 0 to 1. */
  brakeFrontShare: number
  /** Handbrake torque of both rear wheels together, in N·m. */
  handbrakeTorque: number
}

/** The share of drive torque that goes to the front wheels. */
export const frontShare = ({ drivetrain, torqueSplit }: Setup) =>
  drivetrain === 'FWD' ? 1 : drivetrain === 'RWD' ? 0 : torqueSplit

/** The Sedan's untuned starting values. */
export const stockSetup: Readonly<Setup> = Object.freeze({
  mass: 1500,
  displacement: 0.002,
  // 120, 150, 165, 172, 166, 150.7 and 135 N·m at 2 L: 94.7 kW at 6,000 RPM.
  torqueCurve: Object.freeze(
    (
      [
        [1000, 60_000],
        [2000, 75_000],
        [3000, 82_500],
        [4000, 86_000],
        [5000, 83_000],
        [6000, 75_350],
        [6500, 67_500],
      ] as const
    ).map(([rpm, torque]) => Object.freeze({ speed: fromRpm(rpm), torque })),
  ),
  engineSpeedLimit: fromRpm(6500),
  idleSpeed: fromRpm(900),
  launchSpeed: fromRpm(2500),
  engineInertia: 0.12,
  // 56 N·m at 2 L.
  engineBraking: 28_000,
  throttleResponse: 0.1,
  boostPressure: 0,
  turboLag: 0.5,
  gearRatios: Object.freeze([3.6, 2.1, 1.4, 1.03, 0.82]),
  reverseRatio: 3.4,
  finalDrive: 4.1,
  shiftTime: 0.3,
  powerDelivery: 1,
  drivetrain: 'RWD',
  torqueSplit: 0.4,
  differentialLock: 0,
  drivetrainLoss: Object.freeze({ FWD: 0.12, RWD: 0.15, AWD: 0.2 }),
  peakGrip: 1,
  frontCorneringGrip: 0.93,
  peakSlipRatio: 0.1,
  peakSlipAngle: (8 * Math.PI) / 180,
  tyreShape: 1.4,
  reverseTopSpeed: 8,
  frontWeightShare: 0.52,
  wheelbase: 2.8,
  trackWidth: 1.6,
  pitchGyration: 1.3,
  yawGyration: 1.35,
  rollGyration: 0.65,
  maxSteerAngle: (32 * Math.PI) / 180,
  cgHeight: 0.5,
  dragArea: 0.65,
  rollingResistance: 0.012,
  // About 1.8 Hz ride frequency and a damping ratio of 0.6: firm enough that
  // the rear stays loaded when braking starts straight from full throttle.
  frontSpringRate: 50_000,
  rearSpringRate: 46_000,
  frontDamperRate: 5300,
  rearDamperRate: 4900,
  wheelRadius: 0.31,
  wheelInertia: 1.2,
  // Full pedal asks for just under Peak grip, with weight transferred forwards.
  brakeTorque: 4340,
  // In a low gear the engine's inertia holds the rear wheels up under braking, so
  // less weight moves forwards. The share leaves the front tyres room for that.
  brakeFrontShare: 0.7,
  // Enough to lock both rear wheels. The clutch is open while it is held if the
  // engine drives them, so it does not drive against it.
  handbrakeTorque: 6000,
})
