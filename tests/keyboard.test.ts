import { expect, test } from 'vitest'
import { createKeyboard, onGarageKey, onPanelKey, onViewKey } from '../src/input/keyboard'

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

/** A press, or the focus arriving, as it comes from an element of the page. */
function from(element: { tagName: string; type?: string }, type: string, code = '') {
  const event = Object.assign(new Event(type, { cancelable: true }), {
    code,
    key: code,
    repeat: false,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
  })
  Object.defineProperty(event, 'target', { value: element })
  return event
}

const field = { tagName: 'INPUT', type: 'text' }

test.each(['KeyW', 'KeyS', 'KeyA', 'ArrowRight', 'Space', 'KeyR', 'KeyE', 'KeyQ', 'KeyM'])(
  '%s does nothing while a field has the focus, and works again afterwards',
  (code) => {
    const target = new EventTarget()
    const read = createKeyboard(target)
    const typed = from(field, 'keydown', code)
    target.dispatchEvent(typed)
    expect(Object.values(read())).not.toContain(true)
    // The field keeps the key, so a space or an arrow still edits the text.
    expect(typed.defaultPrevented).toBe(false)
    target.dispatchEvent(key('keydown', code))
    expect(Object.values(read())).toContain(true)
  },
)

test.each([
  ['KeyG', onGarageKey],
  ['KeyC', onViewKey],
  ['KeyP', onPanelKey],
] as const)('%s does nothing while a field has the focus', (code, listen) => {
  const target = new EventTarget()
  let presses = 0
  listen(target, () => (presses += 1))
  target.dispatchEvent(from(field, 'keydown', code))
  expect(presses).toBe(0)
  target.dispatchEvent(key('keydown', code))
  expect(presses).toBe(1)
})

test('keys held when typing starts count as released, taps included', () => {
  const target = new EventTarget()
  const read = createKeyboard(target)
  target.dispatchEvent(key('keydown', 'KeyW'))
  target.dispatchEvent(key('keydown', 'KeyE'))
  target.dispatchEvent(from(field, 'focusin'))
  expect([read().accelerate, read().shiftUp]).toEqual([false, false])
})

test('only text and number fields take the keys', () => {
  const target = new EventTarget()
  const read = createKeyboard(target)
  target.dispatchEvent(from({ tagName: 'DIV' }, 'keydown', 'KeyW'))
  target.dispatchEvent(from({ tagName: 'DIV' }, 'focusin'))
  target.dispatchEvent(from({ tagName: 'INPUT', type: 'range' }, 'keydown', 'KeyA'))
  expect([read().accelerate, read().steerLeft]).toEqual([true, true])
})

test('keys held when the file dialog opens count as released', () => {
  const target = new EventTarget()
  const read = createKeyboard(target)
  target.dispatchEvent(key('keydown', 'KeyW'))
  target.dispatchEvent(from({ tagName: 'BUTTON' }, 'click'))
  expect(read().accelerate).toBe(true)
  target.dispatchEvent(from({ tagName: 'INPUT', type: 'file' }, 'click'))
  expect(read().accelerate).toBe(false)
})
