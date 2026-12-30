import { useEffect, useState } from 'react'

/** How often the display is brought up to date, in ms. */
const PERIOD_MS = 100

// One timer for every reader, so React renders them together.
const readers = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | undefined

function subscribe(reader: () => void) {
  readers.add(reader)
  timer ??= setInterval(() => readers.forEach((read) => read()), PERIOD_MS)
  return () => {
    readers.delete(reader)
    if (readers.size > 0) return
    clearInterval(timer)
    timer = undefined
  }
}

/**
 * Reads a value about ten times a second. React renders only when it has
 * changed, so `read` should return a string, a number or a new object.
 */
export function useSampled<T>(read: () => T): T {
  const [value, setValue] = useState(read)
  useEffect(() => subscribe(() => setValue(read)), [read])
  return value
}
