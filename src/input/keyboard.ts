import type { HeldControls } from '../simulation/driveSession'

const KEYS: Record<string, keyof HeldControls> = {
  KeyW: 'accelerate',
  ArrowUp: 'accelerate',
  KeyS: 'brake',
  ArrowDown: 'brake',
  KeyA: 'steerLeft',
  ArrowLeft: 'steerLeft',
  KeyD: 'steerRight',
  ArrowRight: 'steerRight',
  Space: 'handbrake',
  KeyR: 'reset',
  KeyE: 'shiftUp',
  KeyQ: 'shiftDown',
  KeyM: 'switchMode',
}

/** Input types that are dragged or pressed rather than typed into. */
const UNTYPED = ['button', 'checkbox', 'file', 'radio', 'range']

/**
 * A text or number field. While one has the focus the driving, view and panel
 * keys rest, so that typing never steers, shifts or Resets the Sedan.
 */
function isField(target: EventTarget | null) {
  const element = target as { tagName?: string; type?: string; isContentEditable?: boolean } | null
  if (element?.tagName === 'TEXTAREA' || element?.isContentEditable) return true
  return element?.tagName === 'INPUT' && !UNTYPED.includes(element.type ?? 'text')
}

/**
 * Listens to the keyboard and returns a reader of the controls now held, and of
 * any key tapped since the last reading, so that a quick tap is not missed.
 */
export function createKeyboard(target: EventTarget = window): () => HeldControls {
  const down = new Set<string>()
  const tapped = new Set<string>()
  const forget = () => {
    down.clear()
    tapped.clear()
  }

  // macOS browsers report no release for a letter let go while Cmd is held, so
  // forget every key when Cmd goes down or up.
  const clearOnMeta = (event: Event) => {
    if ((event as KeyboardEvent).key === 'Meta') forget()
  }
  target.addEventListener('keydown', clearOnMeta)
  target.addEventListener('keyup', clearOnMeta)

  target.addEventListener('keydown', (pressed) => {
    const event = pressed as KeyboardEvent
    if (!Object.hasOwn(KEYS, event.code) || isField(event.target)) return
    // Leave browser shortcuts such as Cmd+R alone.
    if (event.metaKey || event.ctrlKey || event.altKey) return
    // Arrows and Space would otherwise scroll the page.
    if (event.code.startsWith('Arrow') || event.code === 'Space') event.preventDefault()
    down.add(event.code)
    tapped.add(event.code)
  })
  target.addEventListener('keyup', (event) => down.delete((event as KeyboardEvent).code))
  // Releases that happen while another window has focus are never reported.
  target.addEventListener('blur', forget)
  // The system's file dialog takes the releases of keys held as it opens.
  target.addEventListener('click', (event) => {
    const element = event.target as { tagName?: string; type?: string } | null
    if (element?.tagName === 'INPUT' && element.type === 'file') forget()
  })
  // Typing starts: keys still held count as released.
  target.addEventListener('focusin', (event) => {
    if (isField(event.target)) forget()
  })

  return () => {
    const held: HeldControls = {
      accelerate: false,
      brake: false,
      steerLeft: false,
      steerRight: false,
      handbrake: false,
      reset: false,
      shiftUp: false,
      shiftDown: false,
      switchMode: false,
    }
    for (const code of [...down, ...tapped]) held[KEYS[code]!] = true
    tapped.clear()
    return held
  }
}

/**
 * Calls `press` once for each press of C, which switches the view. It is not
 * one of the held controls: the drive knows nothing of views.
 */
export function onViewKey(target: EventTarget, press: () => void): void {
  onPress(target, 'KeyC', press)
}

/**
 * Calls `press` once for each press of P, which opens and closes the Developer
 * panel. Returns a function that stops listening.
 */
export function onPanelKey(target: EventTarget, press: () => void): () => void {
  return onPress(target, 'KeyP', press)
}

/**
 * Calls `press` once for each press of G, which opens and closes the Garage.
 * Returns a function that stops listening.
 */
export function onGarageKey(target: EventTarget, press: () => void): () => void {
  return onPress(target, 'KeyG', press)
}

function onPress(target: EventTarget, key: string, press: () => void): () => void {
  const listener = (event: Event) => {
    const { code, repeat, metaKey, ctrlKey, altKey } = event as KeyboardEvent
    if (isField(event.target)) return
    // Leave browser shortcuts such as Cmd+C and Cmd+P alone.
    if (code === key && !repeat && !metaKey && !ctrlKey && !altKey) press()
  }
  target.addEventListener('keydown', listener)
  return () => target.removeEventListener('keydown', listener)
}
