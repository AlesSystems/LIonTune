/**
 * A value that can be typed. Enter or leaving the field applies it, and Escape
 * cancels it. While it has the focus the driving keys rest (see keyboard.ts).
 */
import { useEffect, useRef, useState, type FocusEvent } from 'react'

export interface NumberFieldProps {
  label: string
  /** The value as shown, already rounded. */
  text: string
  disabled: boolean
  onEnter: (value: number) => void
}

export function NumberField({ label, text, disabled, onEnter }: NumberFieldProps) {
  /** What is being typed, or null when the field shows the value. */
  const [draft, setDraft] = useState<string | null>(null)
  const field = useRef<HTMLInputElement>(null)
  const cancelled = useRef(false)
  const typing = draft !== null

  // A press elsewhere leaves the field. The sliders, buttons and the drive keep the
  // focus from moving, so the browser would not do it by itself.
  useEffect(() => {
    if (!typing) return
    const leave = (event: Event) => {
      if (event.target !== field.current) field.current?.blur()
    }
    window.addEventListener('pointerdown', leave, true)
    return () => window.removeEventListener('pointerdown', leave, true)
  }, [typing])

  function left(event: FocusEvent<HTMLInputElement>) {
    // Another window taking over doesn't leave the field: typing carries on after.
    if (document.activeElement === event.currentTarget) return
    // A decimal comma works too.
    const typed = draft?.trim().replace(',', '.')
    if (!cancelled.current && typed && draft !== text && Number.isFinite(Number(typed))) {
      onEnter(Number(typed))
    }
    cancelled.current = false
    setDraft(null)
  }

  return (
    <input
      ref={field}
      type="text"
      inputMode="decimal"
      aria-label={label}
      value={draft ?? text}
      disabled={disabled}
      autoComplete="off"
      spellCheck={false}
      // Selected, so that typing replaces the value.
      onFocus={(event) => {
        setDraft((typed) => typed ?? text)
        event.currentTarget.select()
      }}
      // A click would otherwise put the cursor where it landed and drop the selection.
      onMouseUp={(event) => event.preventDefault()}
      onChange={(event) => setDraft(event.target.value)}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== 'Escape') return
        cancelled.current = event.key === 'Escape'
        event.currentTarget.blur()
      }}
      onBlur={left}
      className="pointer-events-auto w-14 rounded border border-white/20 bg-white/10 px-1 text-right select-text focus:border-sky-400 focus:outline-none disabled:border-transparent"
    />
  )
}
