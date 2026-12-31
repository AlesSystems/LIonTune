import { useSyncExternalStore, type ReactNode } from 'react'
import type { Garage } from '../garage/garage'
import {
  controls,
  limitsOf,
  stockValues,
  type ChoiceControl,
  type Control,
  type NumberControl,
} from '../simulation/driveSession'
import { NumberField } from './NumberField'
import { PanelButton } from './PanelButton'
import { SetupsSection } from './SetupsSection'
import { Slider } from './Slider'

/** Mechanical horsepower, in W. */
const HP = 745.7

/** Each group with its controls, in the list's order. */
const groups = [...new Set(controls.map((control) => control.group))].map((name) => ({
  name,
  controls: controls.filter((control) => control.group === name),
}))

/**
 * The Garage: the Setup being driven, the engine's peak figures, and every
 * control by group. It redraws when a value changes, never per frame.
 */
export function GaragePanel({ garage }: { garage: Garage }) {
  const { values, peaks, restoring } = useSyncExternalStore(garage.subscribe, garage.state)

  return (
    <section
      aria-label="Garage"
      className="pointer-events-auto flex min-h-0 flex-col rounded-lg bg-slate-950/80 text-xs text-white tabular-nums"
    >
      {/* Kept above the controls as they scroll, so a change shows at once. */}
      <header className="flex min-h-0 shrink-0 flex-col px-3 pt-2 pb-1.5">
        {restoring ? (
          <>
            <h2 className="font-semibold">Garage</h2>
            <p>Reading your Setups…</p>
          </>
        ) : (
          <SetupsSection garage={garage} />
        )}
        <dl className="mt-1 grid grid-cols-2 gap-1">
          <Peak label="Peak power" value={(peaks.power / HP).toFixed(0)} unit="hp" />
          <Peak label="Peak torque" value={peaks.torque.toFixed(0)} unit="N·m" />
        </dl>
      </header>

      <div className="min-h-0 overflow-y-auto px-3 pb-2" hidden={restoring}>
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
              {group.controls.map((control) =>
                control.kind === 'choice' ? (
                  <ChoiceRow key={control.id} control={control} garage={garage} />
                ) : (
                  <NumberRow key={control.id} control={control} garage={garage} />
                ),
              )}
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

/** A control's name for a screen reader, with the group: two are called “Front share”. */
const nameOf = ({ group, label }: Control) => `${group}: ${label}`

/** A control's name with its mark and its way back to stock, and `children` after them. */
function Heading(props: { control: Control; garage: Garage; children?: ReactNode }) {
  const { control, garage, children } = props
  const { values } = useSyncExternalStore(garage.subscribe, garage.state)
  const { id, label } = control
  const changed = values[id] !== stockValues[id]
  const disabled = control.inactive?.(values) !== undefined

  return (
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
          aria-label={`${nameOf(control)} back to stock`}
          title="Back to stock"
          onClick={() => garage.backToStock([id])}
          className="bg-white/10 px-1.5 !py-0 leading-5"
        >
          ↺
        </PanelButton>
      )}
      {children}
    </div>
  )
}

function ChoiceRow({ control, garage }: { control: ChoiceControl; garage: Garage }) {
  const { values } = useSyncExternalStore(garage.subscribe, garage.state)
  const { id, options } = control

  return (
    <div className="mt-1">
      <Heading control={control} garage={garage} />
      <div role="group" aria-label={nameOf(control)} className="mt-0.5 grid grid-cols-3 gap-1">
        {options.map((option) => {
          const active = values[id] === option
          return (
            <PanelButton
              key={option}
              aria-pressed={active}
              onClick={() => garage.set(id, option)}
              // A border and a filled dot, so that the mark shows without its colour.
              className={`border-2 !py-0 leading-5 ${active ? 'border-white bg-white/25 font-semibold' : 'border-transparent bg-white/10'}`}
            >
              <span aria-hidden="true">{active ? '●' : '○'}</span> {option}
            </PanelButton>
          )
        })}
      </div>
    </div>
  )
}

function NumberRow({ control, garage }: { control: NumberControl; garage: Garage }) {
  const { values } = useSyncExternalStore(garage.subscribe, garage.state)
  const { id, unit, min, max, step, decimals } = control
  const text = control.show(values[id]).toFixed(decimals)
  const reason = control.inactive?.(values)
  const disabled = reason !== undefined

  return (
    <div className="mt-1">
      <Heading control={control} garage={garage}>
        <span className={disabled ? 'text-slate-500' : ''}>
          <NumberField
            label={unit ? `${nameOf(control)} in ${unit}` : nameOf(control)}
            text={text}
            decimals={decimals}
            disabled={disabled}
            onEnter={(typed) => garage.set(id, typed)}
          />
        </span>
        <span className="w-7 text-slate-300">{unit}</span>
      </Heading>
      <div className={disabled ? 'opacity-35' : ''}>
        <Slider
          label={nameOf(control)}
          value={Number(text)}
          min={min}
          max={max}
          step={step}
          stops={limitsOf(control, values)}
          valueText={unit ? `${text} ${unit}` : text}
          disabled={disabled}
          onChange={(next) => garage.set(id, next)}
        />
      </div>
      {reason && <p className="leading-4 text-slate-400">{reason}</p>}
    </div>
  )
}
