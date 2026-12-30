/**
 * A slider of our own: it drags with the pointer captured and never takes the
 * keyboard focus, so the driving keys keep working. A native range input that is
 * kept from the focus doesn't drag reliably.
 */
import type { PointerEvent } from 'react'

export interface SliderProps {
  label: string
  value: number
  min: number
  max: number
  step: number
  /** The value with its unit, for a screen reader. */
  valueText: string
  disabled: boolean
  onChange: (value: number) => void
}

export function Slider(props: SliderProps) {
  const { label, value, min, max, step, valueText, disabled, onChange } = props
  const share = Math.min(1, Math.max(0, (value - min) / (max - min)))

  /** The step nearest to where the pointer is along the track. */
  function follow(event: PointerEvent<HTMLDivElement>) {
    const track = event.currentTarget.getBoundingClientRect()
    const along = Math.min(1, Math.max(0, (event.clientX - track.left) / track.width))
    onChange(min + Math.round((along * (max - min)) / step) * step)
  }

  return (
    <div
      role="slider"
      tabIndex={-1}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={valueText}
      aria-disabled={disabled}
      // Keeps the focus and a text selection from starting.
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        if (disabled || event.button !== 0) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        follow(event)
      }}
      onPointerMove={(event) => {
        if (!disabled && event.currentTarget.hasPointerCapture(event.pointerId)) follow(event)
      }}
      className={`h-4 touch-none py-1.5 ${disabled ? '' : 'cursor-pointer'}`}
    >
      <div className="relative h-1 rounded bg-white/20">
        <div className="h-full rounded bg-sky-400" style={{ width: `${share * 100}%` }} />
        <div
          className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white"
          style={{ left: `${share * 100}%` }}
        />
      </div>
    </div>
  )
}
