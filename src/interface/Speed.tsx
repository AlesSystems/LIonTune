import { useCallback } from 'react'
import type { Readout } from './readout'
import { useSampled } from './useSampled'

const KMH_PER_MS = 3.6
/** Slower backwards than this, in m/s, is not worth saying. */
const BACKWARDS_SPEED = 0.5

/** The speed along the Sedan's heading, in km/h. */
export function Speed({ readout }: { readout: Readout }) {
  const speed = useSampled(
    useCallback(
      () => Math.round(Math.abs(readout.snapshot()?.forwardSpeed ?? 0) * KMH_PER_MS),
      [readout],
    ),
  )
  const backwards = useSampled(
    useCallback(
      () => (readout.snapshot()?.forwardSpeed ?? 0) < -BACKWARDS_SPEED,
      [readout],
    ),
  )
  return (
    <div className="absolute bottom-3 left-3 flex w-40 items-baseline justify-end gap-2 rounded-lg bg-slate-950/70 px-3 py-1.5 text-white">
      <span data-testid="speed" className="text-5xl font-semibold tabular-nums">
        {speed}
      </span>
      <span className="text-sm text-slate-300">km/h</span>
      {backwards && (
        <span className="absolute bottom-full left-0 mb-1 rounded bg-slate-950/70 px-2 text-xs leading-5 text-amber-300">
          backwards
        </span>
      )}
    </div>
  )
}
