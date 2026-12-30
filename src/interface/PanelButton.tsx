import type { ComponentProps } from 'react'

/** A button that never takes the focus, so Space stays the handbrake. */
export function PanelButton(props: ComponentProps<'button'>) {
  return (
    <button
      type="button"
      tabIndex={-1}
      onMouseDown={(event) => event.preventDefault()}
      {...props}
      className={`pointer-events-auto cursor-pointer rounded py-1 hover:bg-white/25 ${props.className}`}
    />
  )
}
