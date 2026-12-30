import RAPIER from '@dimforge/rapier3d-compat'
import type { AxleWheel, WheelStep } from './differential'
import { emptyWorld, GRAVITY, STEP } from './physicsWorld'
import { createPowertrain, type PowertrainControls, type PowertrainState } from './powertrain'
import { stockSetup, type Setup } from './setup'
import { solveTyreForce } from './tyre'
import { add, cross, dot, length, rotate, scale, vector, type Quaternion, type Vector3 } from './vector'

/** What the driver asks for. */
export interface Controls extends PowertrainControls {
  /** -1 (full right lock) to 1 (full left lock). */
  steer: number
}

export interface WheelState {
  /** Wheel centre relative to the centre of gravity, in the body's frame. */
  centre: Vector3
  /**
   * Radians about the body's up axis (+Y), positive towards the Sedan's left.
   * The rear wheels stay at zero.
   */
  steerAngle: number
  /** Radians, positive rolling forwards. It accumulates and is not wrapped. */
  spinAngle: number
  /** rad/s */
  spinSpeed: number
  /** Mount to wheel centre, in m. */
  suspensionLength: number
  /** N */
  load: number
  /** Slip ratio: positive when driving, negative when braking. */
  slip: number
  /**
   * Radians from where the wheel points to where its patch of ground is going,
   * positive to the left.
   */
  slipAngle: number
}

export interface VehicleState extends PowertrainState {
  /** Centre of gravity, in the world. */
  position: Vector3
  orientation: Quaternion
  /** m/s along the Sedan's nose, negative when reversing. */
  forwardSpeed: number
  /** m/s over the ground, in world axes, whichever way the nose points. y is zero. */
  groundVelocity: Vector3
  /** Front left, front right, rear left, rear right. */
  wheels: WheelState[]
}

/** The ground is a flat slab reaching this far from the start, in m. */
const GROUND_HALF_SIZE = 20_000
const AIR_DENSITY = 1.225
/** Suspension length at rest. The springs' free length follows from it. */
const STATIC_LENGTH = 0.3
/** Below this speed, in m/s, slip is measured against it instead of the ground speed. */
const SLIP_REFERENCE_SPEED = 1

/** The front axle's place ahead of the centre of gravity, in m. */
const frontAxle = ({ wheelbase, frontWeightShare }: Readonly<Setup>) =>
  wheelbase * (1 - frontWeightShare)

/**
 * The shell's place ahead of the centre of gravity, in m. It stays at one place on
 * the car, the one that has it at the centre of gravity in the Stock setup.
 */
const shellPlace = (setup: Setup) => frontAxle(setup) - frontAxle(stockSetup)

/** The centre of gravity is the body's origin. */
const massProperties = ({ mass, pitchGyration, yawGyration, rollGyration }: Setup) =>
  [
    mass,
    vector(0, 0, 0),
    vector(mass * pitchGyration ** 2, mass * yawGyration ** 2, mass * rollGyration ** 2),
    { x: 0, y: 0, z: 0, w: 1 },
  ] as const

interface Wheel {
  front: boolean
  mount: Vector3
  freeLength: number
  springRate: number
  damperRate: number
  spinAngle: number
  spinSpeed: number
  suspensionLength: number
  load: number
  steerAngle: number
  /** The tyre's sideways force in the last step, in N, positive to its left. */
  lateralForce: number
  /** Where the tyre touches the ground, or null in the air. */
  contact: { point: Vector3; normal: Vector3 } | null
}

/**
 * The Sedan and the ground under it. It starts at rest at the origin, facing
 * +Z, so its left is +X. Rapier moves the body; every other force is ours.
 */
export function createVehicle(initial: Setup) {
  let setup = initial
  const world = emptyWorld()
  const ground = world.createCollider(
    RAPIER.ColliderDesc.cuboid(GROUND_HALF_SIZE, 1, GROUND_HALF_SIZE).setTranslation(0, -1, 0),
  )
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(0, setup.cgHeight, 0)
      .setCanSleep(false)
      .setAdditionalMassProperties(...massProperties(setup)),
  )
  // The shell only matters if the Sedan touches the ground. It carries no mass.
  const shell = world.createCollider(
    RAPIER.ColliderDesc.cuboid(0.8, 0.3, 2.3)
      .setTranslation(0, 0.15, shellPlace(setup))
      .setDensity(0),
    body,
  )
  body.recomputeMassPropertiesFromColliders()

  /**
   * Where a wheel is mounted, and the free length that has its spring at rest
   * length under the load it carries at rest.
   */
  function mounting(front: boolean, side: number) {
    const share = front ? setup.frontWeightShare : 1 - setup.frontWeightShare
    const springRate = front ? setup.frontSpringRate : setup.rearSpringRate
    const staticLoad = (setup.mass * GRAVITY * share) / 2
    return {
      mount: vector(
        (side * setup.trackWidth) / 2,
        STATIC_LENGTH + setup.wheelRadius - setup.cgHeight,
        front ? frontAxle(setup) : frontAxle(setup) - setup.wheelbase,
      ),
      freeLength: STATIC_LENGTH + staticLoad / springRate,
    }
  }

  const wheels: Wheel[] = [true, true, false, false].map((front, i) => {
    const springRate = front ? setup.frontSpringRate : setup.rearSpringRate
    return {
      front,
      ...mounting(front, i % 2 === 0 ? 1 : -1),
      springRate,
      damperRate: front ? setup.frontDamperRate : setup.rearDamperRate,
      spinAngle: 0,
      spinSpeed: 0,
      suspensionLength: STATIC_LENGTH,
      load: 0,
      steerAngle: 0,
      lateralForce: 0,
      contact: null,
    }
  })

  const powertrain = createPowertrain(setup)

  const forwardSpeed = () => dot(body.linvel(), rotate(body.rotation(), vector(0, 0, 1)))

  /** m/s over the ground, in whichever direction the Sedan is going. */
  const groundSpeed = () => Math.hypot(body.linvel().x, body.linvel().z)

  /**
   * A front wheel's angle for the steering input. The two point at the same
   * turning centre on the rear axle's line (Ackermann), so the inner one turns
   * further.
   */
  function steerAngle(steer: number, side: number) {
    const tangent = Math.tan(steer * setup.maxSteerAngle)
    return Math.atan(tangent / (1 - (side * tangent * setup.trackWidth) / (2 * setup.wheelbase)))
  }

  /** Casts each wheel's ray and works out the suspension force it now carries. */
  function senseGround() {
    const orientation = body.rotation()
    const position = body.translation()
    const up = rotate(orientation, vector(0, 1, 0))
    for (const wheel of wheels) {
      const mount = add(position, rotate(orientation, wheel.mount))
      const reach = wheel.freeLength + setup.wheelRadius
      const hit = ground.castRayAndGetNormal(new RAPIER.Ray(mount, scale(up, -1)), reach, true)
      if (!hit) {
        wheel.suspensionLength = wheel.freeLength
        wheel.load = 0
        wheel.contact = null
        continue
      }
      const { normal, timeOfImpact } = hit
      wheel.suspensionLength = Math.max(0, timeOfImpact - setup.wheelRadius)
      const extensionSpeed = dot(body.velocityAtPoint(mount), normal) / dot(up, normal)
      wheel.load = Math.max(
        0,
        wheel.springRate * (wheel.freeLength - wheel.suspensionLength) -
          wheel.damperRate * extensionSpeed,
      )
      wheel.contact = { point: add(mount, scale(up, -timeOfImpact)), normal }
    }
  }

  /** The directions along the ground in which a wheel rolls and to its left. */
  function heading(wheel: Wheel, normal: Vector3) {
    const nose = rotate(
      body.rotation(),
      vector(Math.sin(wheel.steerAngle), 0, Math.cos(wheel.steerAngle)),
    )
    const flat = add(nose, scale(normal, -dot(nose, normal)))
    const forward = scale(flat, 1 / length(flat))
    return { forward, left: cross(normal, forward) }
  }

  /**
   * How much speed a newton at this contact takes off the body in one step, in
   * m/s, when all four wheels push at once. Pushing together, sideways, they
   * also roll the body; pushing against each other they yaw it. The larger of
   * the two is taken, which errs on the calm side.
   */
  function giveway(point: Vector3, direction: Vector3) {
    const orientation = body.rotation()
    const arm = add(point, scale(body.translation(), -1))
    const up = rotate(orientation, vector(0, 1, 0))
    const sideways = dot(direction, rotate(orientation, vector(1, 0, 0)))
    const roll = (sideways * dot(arm, up)) / setup.rollGyration
    const yaw = dot(cross(arm, direction), up) / setup.yawGyration
    return (STEP * 4 * Math.max(1 + roll ** 2, yaw ** 2)) / setup.mass
  }

  /**
   * One wheel over the coming step: what it does with a drive torque on it, or
   * what torque takes it to a spin speed, which a locked differential asks. It
   * changes nothing, so the powertrain can try things out. The brake opposes spin
   * and can hold the wheel still, but never turns it backwards.
   */
  function wheelResponse(wheel: Wheel, brake: number): AxleWheel {
    const inertia = setup.wheelInertia
    const radius = setup.wheelRadius
    const { contact } = wheel
    let turn: (drive: number) => WheelStep
    /** The ground's force on the tyre if the wheel ends the step at a spin speed. */
    let forceAt = (_spinSpeed: number) => ({ longitudinal: 0, lateral: 0 })
    /** The most torque the ground and the brake can put against the wheel. */
    let resistance = brake

    if (!contact) {
      turn = (drive) => {
        const stopping = drive + (inertia * wheel.spinSpeed) / STEP
        return {
          spinSpeed:
            (Math.sign(stopping) * Math.max(0, Math.abs(stopping) - brake) * STEP) / inertia,
          longitudinal: 0,
          lateral: 0,
        }
      }
    } else {
      const { forward, left } = heading(wheel, contact.normal)
      const velocity = body.velocityAtPoint(contact.point)
      const speed = dot(velocity, forward)
      const carGiveway = giveway(contact.point, forward)
      const sideGiveway = giveway(contact.point, left)
      // The last step's sideways force is added back, so that in a steady corner
      // the force matches the slip the tyre really has, not the slip a step on.
      const sideways = {
        slipSpeed: -dot(velocity, left) + sideGiveway * wheel.lateralForce,
        giveway: sideGiveway,
        grip: wheel.front ? setup.frontCorneringGrip : 1,
      }
      const tyre = (slipSpeed: number, rollingGiveway: number) =>
        solveTyreForce(
          { slipSpeed, giveway: rollingGiveway },
          sideways,
          Math.max(Math.abs(speed), SLIP_REFERENCE_SPEED),
          setup.peakGrip * wheel.load,
          setup.peakSlipRatio,
          setup.peakSlipAngle,
          setup.tyreShape,
        )
      const locked = brake > 0 ? tyre(-speed, carGiveway) : null
      forceAt = (spinSpeed) => tyre(spinSpeed * radius - speed, carGiveway)
      resistance += setup.peakGrip * wheel.load * radius

      turn = (drive) => {
        const stopping = drive + (inertia * wheel.spinSpeed) / STEP
        let torque = drive
        // First see whether the brake can hold the wheel still.
        if (locked) {
          const holding = stopping - locked.longitudinal * radius
          if (Math.abs(holding) <= brake) return { spinSpeed: 0, ...locked }
          torque -= Math.sign(holding) * brake
        }
        const force = tyre(
          (wheel.spinSpeed + (STEP * torque) / inertia) * radius - speed,
          carGiveway + (STEP * radius ** 2) / inertia,
        )
        return {
          spinSpeed:
            wheel.spinSpeed + (STEP * (torque - force.longitudinal * radius)) / inertia,
          ...force,
        }
      }
    }

    // The torque the powertrain settles on is usually the last one it tried.
    let lastDrive = NaN
    let last: ReturnType<typeof turn>
    return {
      spinSpeed: wheel.spinSpeed,
      withTorque(drive) {
        if (drive !== lastDrive) last = turn((lastDrive = drive))
        return last
      },
      atSpeed(spinSpeed) {
        const force = forceAt(spinSpeed)
        const drive =
          (inertia * (spinSpeed - wheel.spinSpeed)) / STEP +
          force.longitudinal * radius +
          Math.sign(spinSpeed) * brake
        return { spinSpeed, ...force, drive }
      },
      brake,
      resistance,
      wheelInertia: inertia,
    }
  }

  function step(controls: Controls) {
    body.resetForces(true)
    body.resetTorques(true)

    const responses = wheels.map((wheel) => {
      const share = wheel.front ? setup.brakeFrontShare : 1 - setup.brakeFrontShare
      const handbrake = wheel.front ? 0 : controls.handbrake * setup.handbrakeTorque
      const brake = (controls.brake * setup.brakeTorque * share + handbrake) / 2
      const side = Math.sign(wheel.mount.x)
      wheel.steerAngle = wheel.front ? steerAngle(controls.steer, side) : 0
      return wheelResponse(wheel, brake)
    })
    const [frontLeft, frontRight, rearLeft, rearRight] = responses
    const driven = powertrain.step(
      controls,
      { front: [frontLeft!, frontRight!], rear: [rearLeft!, rearRight!] },
      groundSpeed(),
      // How hard the Sedan is cornering: its speed × its rate of turning, in m/s².
      groundSpeed() * Math.abs(body.angvel().y),
    )
    const outcomes = [...driven.front, ...driven.rear]

    for (const [i, wheel] of wheels.entries()) {
      const tyreForce = outcomes[i]!
      wheel.spinSpeed = tyreForce.spinSpeed
      wheel.lateralForce = tyreForce.lateral
      wheel.spinAngle += wheel.spinSpeed * STEP

      const { contact } = wheel
      if (!contact) continue
      const { forward, left } = heading(wheel, contact.normal)
      // Rolling resistance stops the wheel's patch of ground, never pushes it back.
      const speed = dot(body.velocityAtPoint(contact.point), forward)
      const rolling =
        -Math.sign(speed) *
        Math.min(
          setup.rollingResistance * wheel.load,
          (Math.abs(speed) * setup.mass) / (4 * STEP),
        )
      body.addForceAtPoint(
        add(
          scale(contact.normal, wheel.load),
          add(scale(forward, tyreForce.longitudinal + rolling), scale(left, tyreForce.lateral)),
        ),
        contact.point,
        true,
      )
    }

    const velocity = body.linvel()
    body.addForce(scale(velocity, -0.5 * AIR_DENSITY * setup.dragArea * length(velocity)), true)

    world.step()
    senseGround()
  }

  /** A copy of the current state that later steps don't change. */
  function read(): VehicleState {
    const position = body.translation()
    const orientation = body.rotation()
    return {
      ...powertrain.read(),
      position: vector(position.x, position.y, position.z),
      orientation: { x: orientation.x, y: orientation.y, z: orientation.z, w: orientation.w },
      forwardSpeed: forwardSpeed(),
      groundVelocity: vector(body.linvel().x, 0, body.linvel().z),
      wheels: wheels.map((wheel) => {
        const { contact } = wheel
        let speed = 0
        let sideSpeed = 0
        if (contact) {
          const { forward, left } = heading(wheel, contact.normal)
          const velocity = body.velocityAtPoint(contact.point)
          speed = dot(velocity, forward)
          sideSpeed = dot(velocity, left)
        }
        const reference = Math.max(Math.abs(speed), SLIP_REFERENCE_SPEED)
        return {
          centre: add(wheel.mount, vector(0, -wheel.suspensionLength, 0)),
          steerAngle: wheel.steerAngle,
          spinAngle: wheel.spinAngle,
          spinSpeed: wheel.spinSpeed,
          suspensionLength: wheel.suspensionLength,
          load: wheel.load,
          slip: contact ? (wheel.spinSpeed * setup.wheelRadius - speed) / reference : 0,
          slipAngle: Math.atan2(sideSpeed, reference),
        }
      }),
    }
  }

  /**
   * Moves the centre of gravity this far forwards on the car. The car stays where
   * it is, so the body's origin moves along the nose, and takes the velocity that
   * point of the car already has, so that no wheel changes its speed over the ground.
   */
  function moveCentre(forwards: number) {
    const arm = rotate(body.rotation(), vector(0, 0, forwards))
    const velocity = add(body.linvel(), cross(body.angvel(), arm))
    body.setTranslation(add(body.translation(), arm), true)
    body.setLinvel(velocity, true)
    shell.setTranslationWrtParent(vector(0, 0.15, shellPlace(setup)))
  }

  /** A Live adjustment: other values for the same drive, which keeps moving. */
  function adjust(next: Setup) {
    const before = setup
    setup = next
    powertrain.adjust(next)

    const heavier = next.mass !== before.mass
    const moved = next.frontWeightShare !== before.frontWeightShare
    // Only for a change: Rapier's setters can change bits even with equal values.
    if (!heavier && !moved) return
    if (heavier) {
      body.setAdditionalMassProperties(...massProperties(setup), true)
      body.recomputeMassPropertiesFromColliders()
    }
    if (moved) moveCentre(setup.wheelbase * (setup.frontWeightShare - before.frontWeightShare))
    for (const wheel of wheels) {
      Object.assign(wheel, mounting(wheel.front, Math.sign(wheel.mount.x)))
    }
    // The next step pushes with the loads and contacts found here.
    senseGround()
  }

  senseGround()
  return { step, read, adjust, forwardSpeed, groundSpeed, free: () => world.free() }
}
