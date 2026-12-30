import RAPIER from '@dimforge/rapier3d-compat'
import { expect, test } from 'vitest'
import { createPhysicsWorld, GRAVITY, STEP } from '../src/simulation/physicsWorld'

test('a freely falling body follows y = -g t² / 2', async () => {
  const world = await createPhysicsWorld()
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic())
  // A body needs a collider to have mass.
  world.createCollider(RAPIER.ColliderDesc.ball(0.5), body)

  const t = 2
  for (let i = 0; i < t / STEP; i++) world.step()

  // The integrator updates velocity before position, so with a step h it
  // overshoots the exact fall by at most g t h / 2. Smaller substeps inside
  // Rapier only reduce that. The extra millimetre covers 32-bit rounding.
  const tolerance = (GRAVITY * t * STEP) / 2 + 0.001
  const expected = -(GRAVITY * t * t) / 2
  expect(Math.abs(body.translation().y - expected)).toBeLessThanOrEqual(tolerance)
  world.free()
})
