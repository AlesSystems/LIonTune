import { useCallback, type ComponentProps } from 'react'
import { readyMadeSetups } from '../simulation/driveSession'
import {
  CHECK_DURATION_MS,
  FRAME_LIMIT_MS,
  FRAME_TARGET_MS,
  JITTER_MS,
  PASS_PERCENT,
} from './frameCheck'
import type { Readout } from './readout'
import type { SetupPicker } from './setupPicker'
import { useSampled } from './useSampled'

/** In the snapshot's order, which fills the grid as seen from above. */
const WHEELS = ['Front left', 'Front right', 'Rear left', 'Rear right']

const PA_PER_BAR = 100_000

/** A signed number that never reads "-0". */
function fixed(value: number, digits: number) {
  const text = value.toFixed(digits)
  return Number(text) === 0 ? (0).toFixed(digits) : text
}

/** A button that never takes the focus, so Space stays the handbrake. */
function PanelButton(props: ComponentProps<'button'>) {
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

/**
 * Frame rate, the Ready-made setups, boost and engine torque, each wheel's load
 * and slip, and the one-minute frame check.
 */
export function DeveloperPanel({ readout, setups }: { readout: Readout; setups: SetupPicker }) {
  const picked = useSampled(useCallback(() => setups.picked(), [setups]))
  const { rate, boost, torque, wheels, status, canvas } = useSampled(
    useCallback(() => {
      const snapshot = readout.snapshot()
      return {
        rate: readout.frameRate(),
        boost: snapshot?.boost,
        torque: snapshot?.engineTorque,
        wheels: snapshot?.wheels,
        ...readout.check(),
      }
    }, [readout]),
  )
  const running = status.phase === 'running'

  return (
    <section
      aria-label="Developer panel"
      className="absolute top-3 right-3 max-h-[calc(100%-1.5rem)] w-72 overflow-y-auto rounded-lg bg-slate-950/80 px-3 py-2 text-xs text-white tabular-nums"
    >
      <div className="flex justify-between font-semibold">
        <h2>Developer panel</h2>
        <span data-testid="rate">{rate === undefined ? '–' : rate.toFixed(0)} FPS</span>
      </div>

      <div role="group" aria-labelledby="setups-heading" className="mt-1.5">
        <h3 id="setups-heading" className="font-semibold">
          Ready-made setups
        </h3>
        <div className="mt-1 grid grid-cols-2 gap-1">
          {readyMadeSetups.map((choice) => {
            const active = choice === picked
            return (
              <PanelButton
                key={choice.name}
                aria-pressed={active}
                onClick={() => setups.pick(choice)}
                // A border and a filled dot, so that the mark shows without its colour.
                // The long name takes a row of its own.
                className={`border-2 px-2 text-left last:col-span-2 ${active ? 'border-white bg-white/25 font-semibold' : 'border-transparent bg-white/10'}`}
              >
                <span aria-hidden="true">{active ? '●' : '○'}</span> {choice.name}
              </PanelButton>
            )
          })}
        </div>
      </div>

      <dl data-testid="engine" className="mt-1.5 rounded bg-white/10 px-2 py-1">
        <Value
          label="Boost"
          value={boost === undefined ? '–' : `${fixed(boost / PA_PER_BAR, 2)} bar`}
        />
        <Value
          label="Engine torque"
          value={torque === undefined ? '–' : `${fixed(torque, 0)} N·m`}
        />
      </dl>

      <div className="mt-1.5 grid grid-cols-2 gap-1">
        {WHEELS.map((name, i) => {
          const wheel = wheels?.[i]
          return (
            <dl key={name} data-testid="wheel" className="rounded bg-white/10 px-2 py-1">
              <div className="font-semibold">{name}</div>
              <Value label="Load" value={wheel ? `${fixed(wheel.load, 0)} N` : '–'} />
              <Value label="Slip ratio" value={wheel ? fixed(wheel.slip, 2) : '–'} />
              <Value
                label="Slip angle"
                value={wheel ? `${fixed((wheel.slipAngle * 180) / Math.PI, 1)}°` : '–'}
              />
            </dl>
          )
        })}
      </div>

      <PanelButton
        onClick={running ? readout.cancelCheck : readout.startCheck}
        className="mt-2 w-full bg-white/15 font-semibold"
      >
        {running ? 'Stop frame check' : 'Start one-minute frame check'}
      </PanelButton>

      <div data-testid="check" className="mt-1.5">
        {status.phase === 'running' && (
          <p>
            Measuring: {Math.floor(status.elapsedMs / 1000)} of {CHECK_DURATION_MS / 1000} s.
            Drive now. Closing the panel doesn't stop it.
          </p>
        )}
        {status.phase === 'cancelled' && (
          <p className="text-amber-300">Cancelled: {status.reason}. No result.</p>
        )}
        {status.phase === 'done' && (
          <>
            <p
              className={`text-sm font-semibold ${status.result.passed ? 'text-emerald-300' : 'text-red-300'}`}
            >
              {status.result.passed ? 'PASS' : 'FAIL'}: {status.result.percent.toFixed(2)}% on
              time
            </p>
            <dl>
              <Value label="On time" value={`${status.result.onTime} of ${status.result.frames}`} />
              <Value label="Slowest frame" value={`${status.result.slowestMs.toFixed(1)} ms`} />
              {canvas && (
                <>
                  <Value label="Canvas" value={`${canvas.width} × ${canvas.height}`} />
                  <Value
                    label="Pixel ratio"
                    value={`${Number((canvas.drawnWidth / canvas.width).toFixed(2))} (${canvas.drawnWidth} × ${canvas.drawnHeight})`}
                  />
                </>
              )}
            </dl>
          </>
        )}
      </div>
      <p className="mt-1 text-[11px] leading-tight text-slate-400">
        Passes when {PASS_PERCENT}% of frames take {FRAME_LIMIT_MS.toFixed(1)} ms or less:{' '}
        {FRAME_TARGET_MS} ms plus {JITTER_MS} ms of timestamp jitter.
      </p>
    </section>
  )
}

function Value({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-slate-300">{label}</dt>
      <dd className="whitespace-nowrap">{value}</dd>
    </div>
  )
}
