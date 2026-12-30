import RAPIER from '@dimforge/rapier3d-compat'

/** Fixed simulation step, in seconds. */
export const STEP = 1 / 120

/** Standard gravity, in m/s². */
export const GRAVITY = 9.80665

/**
 * The Sedan counts as stopped below this speed, in m/s, and as rolling above
 * the next.
 */
export const STOPPED_SPEED = 0.1
export const ROLLING_SPEED = 0.5

/** Loads Rapier and returns an empty world that advances by one STEP at a time. */
export async function createPhysicsWorld(): Promise<RAPIER.World> {
  await RAPIER.init()
  return emptyWorld()
}

/** Another such world, once Rapier is loaded. */
export function emptyWorld(): RAPIER.World {
  const world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 })
  world.timestep = STEP
  return world
}
