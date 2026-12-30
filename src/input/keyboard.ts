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
}

/** Listens to the keyboard and returns a reader of the controls now held. */
export function createKeyboard(): () => HeldControls {
  const down = new Set<string>()

  // macOS browsers report no release for a letter let go while Cmd is held, so
  // forget every key when Cmd goes down or up.
  const clearOnMeta = (event: KeyboardEvent) => {
    if (event.key === 'Meta') down.clear()
  }
  window.addEventListener('keydown', clearOnMeta)
  window.addEventListener('keyup', clearOnMeta)

  window.addEventListener('keydown', (event) => {
    if (!Object.hasOwn(KEYS, event.code)) return
    // Leave browser shortcuts such as Cmd+R alone.
    if (event.metaKey || event.ctrlKey || event.altKey) return
    // Arrows and Space would otherwise scroll the page.
    if (event.code.startsWith('Arrow') || event.code === 'Space') event.preventDefault()
    down.add(event.code)
  })
  window.addEventListener('keyup', (event) => down.delete(event.code))
  // Releases that happen while another window has focus are never reported.
  window.addEventListener('blur', () => down.clear())

  return () => {
    const held: HeldControls = {
      accelerate: false,
      brake: false,
      steerLeft: false,
      steerRight: false,
      handbrake: false,
      reset: false,
    }
    for (const code of down) held[KEYS[code]!] = true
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
