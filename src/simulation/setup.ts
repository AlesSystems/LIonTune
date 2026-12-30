/** The Sedan's values, in SI units. Every one of them changes how it drives. */
export interface Setup {
  /** kg */
  mass: number
  /** W */
  enginePower: number
  /** Share of engine power lost before the wheels, 0 to 1. */
  drivetrainLoss: number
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
  /** Largest force of the Placeholder drive, in N. */
  driveForceCap: number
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

/** The Sedan's untuned starting values. */
export const stockSetup: Readonly<Setup> = Object.freeze({
  mass: 1500,
  enginePower: 94_700,
  drivetrainLoss: 0.15,
  peakGrip: 1,
  frontCorneringGrip: 0.93,
  peakSlipRatio: 0.1,
  peakSlipAngle: (8 * Math.PI) / 180,
  tyreShape: 1.4,
  driveForceCap: 6000,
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
  brakeFrontShare: 0.71,
  // Enough to lock both rear wheels even against full drive, which adds up to
  // 930 N·m on each.
  handbrakeTorque: 6000,
})
