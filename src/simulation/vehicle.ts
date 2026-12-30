import RAPIER from '@dimforge/rapier3d-compat'
import { emptyWorld, GRAVITY, STEP } from './physicsWorld'
import type { Setup } from './setup'
import { solveTyreForce } from './tyre'
import { add, dot, length, rotate, scale, vector, type Quaternion, type Vector3 } from './vector'

/** What the driver asks for, each from 0 to 1. */
export interface Pedals {
  forward: number
  reverse: number
  brake: number
}

export interface WheelState {
  /** Wheel centre relative to the centre of gravity, in the body's frame. */
  centre: Vector3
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
}

export interface VehicleState {
  /** Centre of gravity, in the world. */
  position: Vector3
  orientation: Quaternion
  /** m/s along the Sedan's nose, negative when reversing. */
  forwardSpeed: number
  /** Front left, front right, rear left, rear right. */
  wheels: WheelState[]
}

/** The ground is a flat slab reaching this far from the start, in m. */
const GROUND_HALF_SIZE = 20_000
const AIR_DENSITY = 1.225
/** Suspension length at rest. The springs' free length follows from it. */
const STATIC_LENGTH = 0.3
const TRACK = 1.6
/** Radii of gyration in m, about the left, up and forward axes (pitch, yaw, roll). */
const GYRATION = vector(1.3, 1.35, 0.65)
/** Below this speed, in m/s, slip is measured against it instead of the ground speed. */
const SLIP_REFERENCE_SPEED = 1
/** Reverse drive fades out over this much speed, in m/s, below the reverse top speed. */
const REVERSE_FADE = 1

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
  /** Where the tyre touches the ground, or null in the air. */
  contact: { point: Vector3; normal: Vector3; forward: Vector3 } | null
}

/**
 * The Sedan and the ground under it. It starts at rest at the origin, facing
 * +Z, so its left is +X. Rapier moves the body; every other force is ours.
 */
export function createVehicle(setup: Setup) {
  const world = emptyWorld()
  const ground = world.createCollider(
    RAPIER.ColliderDesc.cuboid(GROUND_HALF_SIZE, 1, GROUND_HALF_SIZE).setTranslation(0, -1, 0),
  )
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(0, setup.cgHeight, 0)
      .setCanSleep(false)
      .setAdditionalMassProperties(
        setup.mass,
        vector(0, 0, 0),
        vector(
          setup.mass * GYRATION.x ** 2,
          setup.mass * GYRATION.y ** 2,
          setup.mass * GYRATION.z ** 2,
        ),
        { x: 0, y: 0, z: 0, w: 1 },
      ),
  )
  // The shell only matters if the Sedan touches the ground. It carries no mass.
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(0.8, 0.3, 2.3).setTranslation(0, 0.15, 0).setDensity(0),
    body,
  )
  body.recomputeMassPropertiesFromColliders()

  const frontAxle = setup.wheelbase * (1 - setup.frontWeightShare)
  const rearAxle = frontAxle - setup.wheelbase
  const wheels: Wheel[] = [true, true, false, false].map((front, i) => {
    const share = front ? setup.frontWeightShare : 1 - setup.frontWeightShare
    const springRate = front ? setup.frontSpringRate : setup.rearSpringRate
    const staticLoad = (setup.mass * GRAVITY * share) / 2
    return {
      front,
      mount: vector(
        (i % 2 === 0 ? TRACK : -TRACK) / 2,
        STATIC_LENGTH + setup.wheelRadius - setup.cgHeight,
        front ? frontAxle : rearAxle,
      ),
      freeLength: STATIC_LENGTH + staticLoad / springRate,
      springRate,
      damperRate: front ? setup.frontDamperRate : setup.rearDamperRate,
      spinAngle: 0,
      spinSpeed: 0,
      suspensionLength: STATIC_LENGTH,
      load: 0,
      contact: null,
    }
  })

  const forwardSpeed = () => dot(body.linvel(), rotate(body.rotation(), vector(0, 0, 1)))

  /** Casts each wheel's ray and works out the suspension force it now carries. */
  function senseGround() {
    const orientation = body.rotation()
    const position = body.translation()
    const up = rotate(orientation, vector(0, 1, 0))
    const nose = rotate(orientation, vector(0, 0, 1))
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
      const flat = add(nose, scale(normal, -dot(nose, normal)))
      wheel.contact = {
        point: add(mount, scale(up, -timeOfImpact)),
        normal,
        forward: scale(flat, 1 / length(flat)),
      }
    }
  }

  /** Drive torque on each rear wheel, in N·m. */
  function driveTorque(pedals: Pedals) {
    const rearSpin = (wheels[2]!.spinSpeed + wheels[3]!.spinSpeed) / 2
    const wheelPower = setup.enginePower * (1 - setup.drivetrainLoss)
    const surfaceSpeed = Math.abs(rearSpin * setup.wheelRadius)
    const available = Math.min(setup.driveForceCap, wheelPower / surfaceSpeed)
    const reverseRoom = (setup.reverseTopSpeed + forwardSpeed()) / REVERSE_FADE
    const reverse = pedals.reverse * Math.min(1, Math.max(0, reverseRoom))
    return (available * (pedals.forward - reverse) * setup.wheelRadius) / 2
  }

  /**
   * Turns one wheel over a step and returns the force the ground gives its tyre
   * along the contact's forward direction. The brake opposes spin and can hold
   * the wheel still, but never turns it backwards.
   */
  function spinWheel(wheel: Wheel, drive: number, brake: number): number {
    const inertia = setup.wheelInertia
    const radius = setup.wheelRadius
    const stopping = drive + (inertia * wheel.spinSpeed) / STEP
    const { contact } = wheel
    if (!contact) {
      wheel.spinSpeed =
        (Math.sign(stopping) * Math.max(0, Math.abs(stopping) - brake) * STEP) / inertia
      return 0
    }

    const speed = dot(body.velocityAtPoint(contact.point), contact.forward)
    // Each wheel is taken to move a quarter of the mass.
    const carGiveway = (STEP * 4) / setup.mass
    const tyre = (slipSpeed: number, giveway: number) =>
      solveTyreForce(
        slipSpeed,
        giveway,
        Math.max(Math.abs(speed), SLIP_REFERENCE_SPEED),
        setup.peakGrip * wheel.load,
        setup.peakSlipRatio,
        setup.tyreShape,
      )

    // First see whether the brake can hold the wheel still.
    const lockedForce = tyre(-speed, carGiveway)
    const holding = stopping - lockedForce * radius
    if (Math.abs(holding) <= brake) {
      wheel.spinSpeed = 0
      return lockedForce
    }
    const torque = drive - Math.sign(holding) * brake
    const force = tyre(
      (wheel.spinSpeed + (STEP * torque) / inertia) * radius - speed,
      carGiveway + (STEP * radius ** 2) / inertia,
    )
    wheel.spinSpeed += (STEP * (torque - force * radius)) / inertia
    return force
  }

  function step(pedals: Pedals) {
    body.resetForces(true)
    body.resetTorques(true)

    const rearDrive = driveTorque(pedals)
    for (const wheel of wheels) {
      const share = wheel.front ? setup.brakeFrontShare : 1 - setup.brakeFrontShare
      const brake = (pedals.brake * setup.brakeTorque * share) / 2
      const tyreForce = spinWheel(wheel, wheel.front ? 0 : rearDrive, brake)
      wheel.spinAngle += wheel.spinSpeed * STEP

      const { contact } = wheel
      if (!contact) continue
      // Rolling resistance stops the wheel's patch of ground, never pushes it back.
      const speed = dot(body.velocityAtPoint(contact.point), contact.forward)
      const rolling =
        -Math.sign(speed) *
        Math.min(
          setup.rollingResistance * wheel.load,
          (Math.abs(speed) * setup.mass) / (4 * STEP),
        )
      body.addForceAtPoint(
        add(scale(contact.normal, wheel.load), scale(contact.forward, tyreForce + rolling)),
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
      position: vector(position.x, position.y, position.z),
      orientation: { x: orientation.x, y: orientation.y, z: orientation.z, w: orientation.w },
      forwardSpeed: forwardSpeed(),
      wheels: wheels.map((wheel) => {
        const { contact } = wheel
        const speed = contact ? dot(body.velocityAtPoint(contact.point), contact.forward) : 0
        return {
          centre: add(wheel.mount, vector(0, -wheel.suspensionLength, 0)),
          spinAngle: wheel.spinAngle,
          spinSpeed: wheel.spinSpeed,
          suspensionLength: wheel.suspensionLength,
          load: wheel.load,
          slip: contact
            ? (wheel.spinSpeed * setup.wheelRadius - speed) /
              Math.max(Math.abs(speed), SLIP_REFERENCE_SPEED)
            : 0,
        }
      }),
    }
  }

  senseGround()
  return { step, read, forwardSpeed, free: () => world.free() }
}
