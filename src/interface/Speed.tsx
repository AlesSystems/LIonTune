import { useCallback } from 'react'
import type { Snapshot } from '../simulation/driveSession'
import { Engine } from './Engine'
import type { Readout } from './readout'
import { useSampled } from './useSampled'

const KMH_PER_MS = 3.6
/** Slower in reverse than this, in m/s, is not worth saying. */
const REVERSE_SPEED = 0.5

/** m/s over the ground, whichever way the Sedan points. */
const overGround = (snapshot: Snapshot | undefined) =>
  snapshot ? Math.hypot(snapshot.groundVelocity.x, snapshot.groundVelocity.z) : 0

/** The gear, the speed over the ground in km/h, and the engine's RPM below. */
export function Speed({ readout }: { readout: Readout }) {
  const speed = useSampled(
    useCallback(
      () => Math.round(overGround(readout.snapshot()) * KMH_PER_MS),
      [readout],
    ),
  )
  const reversing = useSampled(
    useCallback(() => {
      const snapshot = readout.snapshot()
      return !!snapshot?.reverseEngaged && overGround(snapshot) > REVERSE_SPEED
    }, [readout]),
  )
  return (
    <div className="absolute bottom-3 left-3 w-56 rounded-lg bg-slate-950/70 px-3 py-1.5 text-white">
      <Engine readout={readout}>
        <div className="flex items-baseline gap-2">
          <span data-testid="speed" className="text-5xl font-semibold tabular-nums">
            {speed}
          </span>
          <span className="w-8 text-sm text-slate-300">km/h</span>
        </div>
      </Engine>
      {reversing && (
        <span className="absolute bottom-full left-0 mb-1 rounded bg-slate-950/70 px-2 text-xs leading-5 text-amber-300">
          reverse
        </span>
      )}
    </div>
  )
}
