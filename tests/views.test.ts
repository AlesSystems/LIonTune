import { expect, test } from 'vitest'
import { onViewKey } from '../src/input/keyboard'
import { createLook, type LookLimits } from '../src/scene/look'

const around: LookLimits = { yaw: Infinity, up: 0.3, down: 1 }
const narrow: LookLimits = { yaw: 2, up: 0.5, down: 0.5 }
const dragged = (x: number, y: number) => ({ x, y, held: true })
const released = { x: 0, y: 0, held: false }

test('looks right when dragged right and up when dragged up', () => {
  const { yaw, pitch } = createLook().update(dragged(10, -10), narrow, 1 / 60)

  expect(yaw).toBeGreaterThan(0)
  expect(pitch).toBeGreaterThan(0)
})

test('holds still while the button is down', () => {
  const look = createLook()
  const before = look.update(dragged(100, 0), narrow, 1 / 60).yaw

  expect(look.update(dragged(0, 0), narrow, 5).yaw).toBe(before)
})

test('eases back the same at any refresh rate', () => {
  const after = [30, 60, 144].map((rate) => {
    const look = createLook()
    look.update(dragged(200, 40), narrow, 0)
    let angles = { yaw: NaN, pitch: NaN }
    for (let i = 0; i < rate / 2; i++) angles = look.update(released, narrow, 1 / rate)
    return { ...angles }
  })

  for (const { yaw, pitch } of after) {
    // Half a second is two and a half lags of 0.2 s.
    expect(yaw).toBeCloseTo(1 * Math.exp(-2.5), 10)
    expect(pitch).toBeCloseTo(-0.2 * Math.exp(-2.5), 10)
  }
})

test('stops at the limits, and turns back at once from them', () => {
  const look = createLook()

  expect(look.update(dragged(5000, -5000), narrow, 0)).toEqual({ yaw: 2, pitch: 0.5 })
  expect(look.update(dragged(-100, 0), narrow, 0).yaw).toBeCloseTo(1.5)
  expect(look.update(dragged(-5000, 5000), narrow, 0)).toEqual({ yaw: -2, pitch: -0.5 })
})

test('goes all the way round where there is no sideways limit', () => {
  // 4 radians to the right is the same direction as 2.28 to the left.
  const { yaw } = createLook().update(dragged(800, 0), around, 0)

  expect(yaw).toBeCloseTo(4 - 2 * Math.PI)
})

test('C acts once for each press, and leaves shortcuts alone', () => {
  const target = new EventTarget()
  let presses = 0
  onViewKey(target, () => presses++)
  const down = (keys: object) =>
    target.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyC', ...keys }))

  down({})
  down({ repeat: true })
  down({ repeat: true })
  expect(presses).toBe(1)

  down({ metaKey: true })
  down({ ctrlKey: true })
  down({ altKey: true })
  down({ code: 'KeyV' })
  expect(presses).toBe(1)

  down({})
  expect(presses).toBe(2)
})
