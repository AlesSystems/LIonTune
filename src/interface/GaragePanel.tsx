import { useSyncExternalStore } from 'react'
import type { Garage } from '../garage/garage'
import { controls, stockValues, type Control } from '../simulation/driveSession'
import { NumberField } from './NumberField'
import { PanelButton } from './PanelButton'
import { Slider } from './Slider'

/** Mechanical horsepower, in W. */
const HP = 745.7

/** Each group with its controls, in the list's order. */
const groups = [...new Set(controls.map((control) => control.group))].map((name) => ({
  name,
  controls: controls.filter((control) => control.group === name),
}))

/**
 * The Garage: the engine's peak figures, and every control by group. It redraws
 * when a value changes, never per frame.
 */
export function GaragePanel({ garage }: { garage: Garage }) {
  const { values, peaks } = useSyncExternalStore(garage.subscribe, garage.state)

  return (
    <section
      aria-label="Garage"
      className="pointer-events-auto flex min-h-0 flex-col rounded-lg bg-slate-950/80 text-xs text-white tabular-nums"
    >
      {/* Kept above the controls as they scroll, so a change shows at once. */}
      <header className="px-3 pt-2 pb-1.5">
        <h2 className="font-semibold">Garage</h2>
        <dl className="mt-1 grid grid-cols-2 gap-1">
          <Peak label="Peak power" value={(peaks.power / HP).toFixed(0)} unit="hp" />
          <Peak label="Peak torque" value={peaks.torque.toFixed(0)} unit="N·m" />
        </dl>
      </header>

      <div className="min-h-0 overflow-y-auto px-3 pb-2">
        {groups.map((group) => {
          const changed = group.controls
            .filter(({ id }) => values[id] !== stockValues[id])
            .map(({ id }) => id)
          return (
            <div key={group.name} role="group" aria-label={group.name} className="mt-1.5">
              <div className="flex h-6 items-center justify-between border-b border-white/15">
                <h3 className="font-semibold tracking-wide text-slate-400 uppercase">
                  {group.name}
                </h3>
                {changed.length > 0 && (
                  <PanelButton
                    aria-label={`${group.name} back to stock`}
                    onClick={() => garage.backToStock(changed)}
                    className="bg-white/10 px-2 !py-0 leading-5"
                  >
                    ↺ Back to stock
                  </PanelButton>
                )}
              </div>
              {group.controls.map((control) => (
                <Row key={control.id} control={control} garage={garage} />
              ))}
            </div>
          )
        })}
      </div>
    </section>
  )
}

function Peak({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <div className="rounded bg-white/10 px-2 py-1">
      <dt className="text-slate-300">{label}</dt>
      <dd>
        <span data-testid={label} className="text-lg font-semibold">
          {value}
        </span>{' '}
        {unit}
      </dd>
    </div>
  )
}

function Row({ control, garage }: { control: Control; garage: Garage }) {
  const { values } = useSyncExternalStore(garage.subscribe, garage.state)
  const { id, label, unit, min, max, step, decimals } = control
  const value = control.show(values[id])
  const text = value.toFixed(decimals)
  const changed = values[id] !== stockValues[id]
  const reason = control.inactive?.(values)
  const disabled = reason !== undefined

  return (
    <div className="mt-1">
      <div className="flex h-5 items-center gap-1">
        {/* A dot and bold type, so that the mark shows without its colour. */}
        <span
          className={`whitespace-nowrap ${disabled ? 'text-slate-500' : ''} ${changed ? 'font-semibold text-amber-300' : ''}`}
        >
          {label}
          {changed && <span aria-label="changed from stock"> ●</span>}
        </span>
        <span className="ml-auto" />
        {changed && (
          <PanelButton
            aria-label={`${label} back to stock`}
            title="Back to stock"
            onClick={() => garage.backToStock([id])}
            className="bg-white/10 px-1.5 !py-0 leading-5"
          >
            ↺
          </PanelButton>
        )}
        <span className={disabled ? 'text-slate-500' : ''}>
          <NumberField
            label={`${label} in ${unit}`}
            text={text}
            disabled={disabled}
            onEnter={(typed) => garage.set(id, typed)}
          />
        </span>
        <span className="w-7 text-slate-300">{unit}</span>
      </div>
      <div className={disabled ? 'opacity-35' : ''}>
        <Slider
          label={label}
          value={Number(text)}
          min={min}
          max={max}
          step={step}
          valueText={`${text} ${unit}`}
          disabled={disabled}
          onChange={(next) => garage.set(id, next)}
        />
      </div>
      {reason && <p className="leading-4 text-slate-400">{reason}</p>}
    </div>
  )
}
