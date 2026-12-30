import { useCallback, type ReactNode } from 'react'
import type { Readout } from './readout'
import { useSampled } from './useSampled'

const RPM_PER_RAD_PER_S = 30 / Math.PI
/** RPM is shown to the nearest this, so that the last digits don't flicker. */
const RPM_STEP = 50
/** From this share of the RPM limit on, the Sedan is near it. */
const NEAR_LIMIT = 0.92
/** Stripes, so that the zone near the limit shows without its colour. */
const STRIPES =
  'repeating-linear-gradient(135deg, transparent 0 2px, rgb(255 255 255 / 0.45) 2px 4px)'

/**
 * The gear beside `children`, with the engine's RPM and a bar towards the limit
 * below. Sampled ten times a second, which is enough to read; the bar's
 * transition fills the gaps.
 */
export function Engine({ readout, children }: { readout: Readout; children: ReactNode }) {
  const gear = useSampled(
    useCallback(() => {
      const gear = readout.snapshot()?.gear
      return gear === undefined ? '–' : gear < 0 ? 'R' : String(gear)
    }, [readout]),
  )
  const rpm = useSampled(
    useCallback(() => {
      const speed = readout.snapshot()?.engineSpeed ?? 0
      return Math.round((speed * RPM_PER_RAD_PER_S) / RPM_STEP) * RPM_STEP
    }, [readout]),
  )
  const limit = useSampled(
    useCallback(
      () => (readout.snapshot()?.engineSpeedLimit ?? 0) * RPM_PER_RAD_PER_S,
      [readout],
    ),
  )
  const near = useSampled(
    useCallback(() => {
      const snapshot = readout.snapshot()
      return !!snapshot && snapshot.engineSpeed >= NEAR_LIMIT * snapshot.engineSpeedLimit
    }, [readout]),
  )
  const filled = limit > 0 ? Math.min(100, (rpm / limit) * 100) : 0
  const zone = `${NEAR_LIMIT * 100}%`

  return (
    <>
      <div className="flex items-baseline justify-between">
        <span data-testid="gear" className="w-10 text-center text-5xl font-bold">
          {gear}
        </span>
        {children}
      </div>

      <div className="relative mt-1 h-2 bg-white/15">
        <div
          className={`h-full transition-[width] duration-100 ease-linear ${near ? 'bg-red-500' : 'bg-white'}`}
          style={{ width: `${filled}%` }}
        />
        {/* The marked zone, drawn over the fill so that it stays in sight. */}
        <div
          className="absolute inset-y-0 right-0 bg-red-500/40"
          style={{ left: zone, backgroundImage: STRIPES }}
        />
        <div className="absolute -inset-y-1 w-0.5 bg-red-400" style={{ left: zone }} />
      </div>

      <div
        className={`mt-1 flex justify-end gap-1 tabular-nums ${near ? 'text-red-400' : ''}`}
      >
        <span data-testid="rpm" className="text-xl font-semibold">
          {rpm}
        </span>
        <span className="w-8 self-end text-sm leading-6">rpm</span>
      </div>
    </>
  )
}
