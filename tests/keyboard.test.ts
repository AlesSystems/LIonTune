import { expect, test } from 'vitest'
import { createKeyboard } from '../src/input/keyboard'

const key = (type: 'keydown' | 'keyup', code: string) =>
  Object.assign(new Event(type), { code, key: code, metaKey: false, ctrlKey: false, altKey: false })

function open() {
  const target = new EventTarget()
  const read = createKeyboard(target)
  return {
    read,
    down: (code: string) => target.dispatchEvent(key('keydown', code)),
    up: (code: string) => target.dispatchEvent(key('keyup', code)),
    blur: () => target.dispatchEvent(new Event('blur')),
  }
}

test.each([
  ['KeyE', 'shiftUp'],
  ['KeyQ', 'shiftDown'],
  ['KeyM', 'switchMode'],
  ['KeyR', 'reset'],
] as const)('a quick tap of %s is reported as held once', (code, control) => {
  const { read, down, up } = open()
  expect(read()[control]).toBe(false)
  down(code)
  up(code)
  expect(read()[control]).toBe(true)
  expect(read()[control]).toBe(false)
})

test('a key is reported for as long as it is held', () => {
  const { read, down, up } = open()
  down('KeyE')
  expect([read().shiftUp, read().shiftUp]).toEqual([true, true])
  up('KeyE')
  expect(read().shiftUp).toBe(false)
})

test('keys are forgotten when the window loses focus, taps included', () => {
  const { read, down, up, blur } = open()
  down('KeyE')
  up('KeyE')
  down('KeyW')
  blur()
  expect([read().shiftUp, read().accelerate]).toEqual([false, false])
})
