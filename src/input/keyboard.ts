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
    if (!Object.hasOwn(KEYS, event.code)) return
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

function onPress(target: EventTarget, key: string, press: () => void): () => void {
  const listener = (event: Event) => {
    const { code, repeat, metaKey, ctrlKey, altKey } = event as KeyboardEvent
    // Leave browser shortcuts such as Cmd+C and Cmd+P alone.
    if (code === key && !repeat && !metaKey && !ctrlKey && !altKey) press()
  }
  target.addEventListener('keydown', listener)
  return () => target.removeEventListener('keydown', listener)
}
