import { useEffect, type RefObject } from 'react'

/**
 * While `active`, a press elsewhere leaves the field. The sliders, buttons and the
 * drive keep the focus from moving, so the browser would not do it by itself.
 */
export function useLeaveOnPressElsewhere(field: RefObject<HTMLInputElement | null>, active = true) {
  useEffect(() => {
    if (!active) return
    const leave = (event: Event) => {
      if (event.target !== field.current) field.current?.blur()
    }
    window.addEventListener('pointerdown', leave, true)
    return () => window.removeEventListener('pointerdown', leave, true)
  }, [field, active])
}
