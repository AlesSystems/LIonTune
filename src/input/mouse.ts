/** How far the mouse was dragged since the last reading, in CSS pixels. */
export interface Drag {
  /** To the right. */
  x: number
  /** Downwards. */
  y: number
  /** Whether the button is still down. */
  held: boolean
}

/** Listens for drags on the canvas and returns a reader of them. */
export function createMouseDrag(canvas: HTMLElement): () => Drag {
  let pointer: number | undefined
  let lastX = 0
  let lastY = 0
  let x = 0
  let y = 0

  const end = () => {
    if (pointer !== undefined && canvas.hasPointerCapture(pointer)) {
      canvas.releasePointerCapture(pointer)
    }
    pointer = undefined
  }
  const endOwn = (event: PointerEvent) => {
    if (event.pointerId === pointer) end()
  }

  // A touch drag would otherwise pan the page and cancel the pointer.
  canvas.style.touchAction = 'none'
  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || pointer !== undefined) return
    // Dragging would otherwise select text on the page.
    event.preventDefault()
    pointer = event.pointerId
    lastX = event.clientX
    lastY = event.clientY
    // Keeps the moves and the release coming from outside the window.
    canvas.setPointerCapture(pointer)
  })
  canvas.addEventListener('pointermove', (event) => {
    if (event.pointerId !== pointer) return
    // The button came up without a release being reported.
    if ((event.buttons & 1) === 0) return end()
    x += event.clientX - lastX
    y += event.clientY - lastY
    lastX = event.clientX
    lastY = event.clientY
  })
  canvas.addEventListener('pointerup', endOwn)
  canvas.addEventListener('pointercancel', endOwn)
  canvas.addEventListener('lostpointercapture', endOwn)
  window.addEventListener('blur', end)

  return () => {
    const drag = { x, y, held: pointer !== undefined }
    x = y = 0
    return drag
  }
}
