/**
 * The Garage's part for Setups: which one is being driven, saving it, the list to
 * load from, and the questions about them. The questions are shown here rather
 * than over the drive, which carries on.
 */
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { Garage, GarageState, SetupName } from '../garage/garage'
import { fileName } from '../garage/setupFile'
import { readyMadeSetups } from '../simulation/driveSession'
import { PanelButton } from './PanelButton'

export function SetupsSection({ garage }: { garage: Garage }) {
  const state = useSyncExternalStore(garage.subscribe, garage.state)
  const { loaded, unsaved, question, canSave, storageProblem, notices } = state
  const [listOpen, setListOpen] = useState(false)
  const kind = loaded && (loaded.kind === 'saved' ? 'Saved setup' : 'Ready-made setup')

  return (
    <div data-testid="setups" className="flex min-h-0 flex-col">
      {/* Beside the panel's title, so that the name below has the whole width. */}
      <div className="flex justify-end gap-1">
        <h2 className="mr-auto font-semibold">Garage</h2>
        <Choice onClick={garage.save} disabled={!canSave}>
          Save
        </Choice>
        {loaded?.kind === 'saved' && (
          <Choice onClick={garage.saveAs} disabled={!canSave}>
            Save as…
          </Choice>
        )}
        <Choice
          aria-expanded={listOpen && !question}
          onClick={() => {
            if (question) garage.cancel()
            else if (!listOpen) void garage.refresh()
            setListOpen(question ? true : !listOpen)
          }}
        >
          Load {listOpen && !question ? '▴' : '▾'}
        </Choice>
      </div>
      <p
        data-testid="setup-name"
        title={loaded?.name}
        className={`mt-0.5 truncate text-sm font-semibold ${loaded ? '' : 'text-slate-300 italic'}`}
      >
        <bdi>{loaded?.name ?? 'Unnamed setup'}</bdi>
      </p>
      {/* Always there, so that nothing moves when the mark comes. */}
      <p data-testid="setup-status" className="leading-4 text-slate-400">
        {kind}
        {kind && unsaved && ' · '}
        {unsaved && <span className="font-semibold text-amber-300">● Unsaved changes</span>}
      </p>

      {storageProblem && (
        <p role="alert" className="mt-1 rounded border border-amber-300/60 px-2 py-1 text-amber-200">
          ⚠ {storageProblem}
        </p>
      )}
      {notices.length > 0 && (
        <div
          role="status"
          className="mt-1 flex max-h-36 min-h-0 items-start gap-1 overflow-y-auto rounded bg-white/10 px-2 py-1"
        >
          <div className="min-w-0 flex-1 wrap-anywhere">
            {notices.map((notice) => (
              <p key={notice}>{notice}</p>
            ))}
          </div>
          <Choice aria-label="Dismiss" onClick={garage.dismissNotices}>
            ✕
          </Choice>
        </div>
      )}

      {question ? (
        <Asked garage={garage} state={state} done={() => setListOpen(false)} />
      ) : (
        listOpen && (
          <>
            <List garage={garage} state={state} done={() => setListOpen(false)} />
            <Backup garage={garage} state={state} />
          </>
        )
      )}
    </div>
  )
}

function Choice(props: Parameters<typeof PanelButton>[0]) {
  return (
    <PanelButton
      {...props}
      className={`shrink-0 bg-white/15 px-2 !py-0 leading-5 disabled:cursor-default disabled:opacity-35 disabled:hover:bg-white/15 ${props.className ?? ''}`}
    />
  )
}

/** The Ready-made setups first, then the Saved setups by name. */
function List({ garage, state, done }: { garage: Garage; state: GarageState; done: () => void }) {
  const row = (setup: SetupName) => {
    const driven = state.loaded?.kind === setup.kind && state.loaded.name === setup.name
    return (
      <li key={`${setup.kind} ${setup.name}`} className="flex items-center gap-1">
        <PanelButton
          aria-pressed={driven}
          title={setup.name}
          onClick={() => {
            done()
            garage.load(setup)
          }}
          // A filled dot and bold type, so that the mark shows without its colour.
          className={`min-w-0 flex-1 truncate px-2 !py-0 text-left leading-5 ${driven ? 'bg-white/20 font-semibold' : ''}`}
        >
          <span aria-hidden="true">{driven ? '●' : '○'}</span> <bdi>{setup.name}</bdi>
        </PanelButton>
        {setup.kind === 'saved' && (
          <PanelButton
            aria-label={`Delete ${setup.name}`}
            title="Delete"
            onClick={() => garage.askDelete(setup.name)}
            className="shrink-0 bg-white/10 px-1.5 !py-0 leading-5"
          >
            ✕
          </PanelButton>
        )}
      </li>
    )
  }
  const heading = (text: string) => (
    <li className="px-1 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
      {text}
    </li>
  )

  return (
    <ul
      aria-label="Setups"
      className="mt-1 max-h-56 min-h-0 overflow-y-auto rounded border border-white/15 p-1"
    >
      {heading('Ready-made')}
      {readyMadeSetups.map(({ name }) => row({ kind: 'ready-made', name }))}
      {heading('Saved')}
      {state.saved.map((name) => row({ kind: 'saved', name }))}
      {state.saved.length === 0 && <li className="px-2 text-slate-400">None yet</li>}
    </ul>
  )
}

/** Saves a text as a file, without sending it anywhere. */
function download(name: string, text: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  link.download = name
  link.click()
  // Not at once, as the download may not have started to read it.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}

/** Export and import, under the list they copy from and add to. */
function Backup({ garage, state }: { garage: Garage; state: GarageState }) {
  const { canSave, saved } = state
  const picker = useRef<HTMLInputElement>(null)
  const reasons = [
    saved.length === 0 && 'Export needs a Saved setup.',
    !canSave && 'Import needs Setups to be kept.',
  ].filter(Boolean)

  return (
    <div className="mt-1 shrink-0">
      <div className="flex gap-1">
        <Choice
          disabled={saved.length === 0}
          onClick={async () => {
            const text = await garage.exportSetups()
            if (text !== undefined) download(fileName(new Date()), text)
          }}
        >
          Export to file
        </Choice>
        <Choice disabled={!canSave} onClick={() => picker.current?.click()}>
          Import from file…
        </Choice>
      </div>
      {reasons.length > 0 && <p className="mt-0.5 text-slate-400">{reasons.join(' ')}</p>}
      <input
        ref={picker}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0]
          // Emptied, so that choosing the same file again is a change too.
          event.target.value = ''
          if (file) void garage.importFile(file)
        }}
      />
    </div>
  )
}

/** The one question now open. */
function Asked({ garage, state, done }: { garage: Garage; state: GarageState; done: () => void }) {
  const { question, problem, loaded, canSave } = state
  if (!question) return null
  const quoted = (name: string) => (
    <strong>
      “<bdi>{name}</bdi>”
    </strong>
  )
  const cancel = (
    <Choice
      onClick={() => {
        done()
        garage.cancel()
      }}
    >
      Cancel
    </Choice>
  )

  return (
    <div
      role="group"
      aria-label="Question"
      className="mt-1 min-h-0 overflow-y-auto rounded border border-sky-400 bg-slate-900 px-2 py-1.5 wrap-anywhere"
    >
      {question.kind === 'name' ? (
        <NameField garage={garage} problem={problem} cancel={cancel} />
      ) : (
        <>
          {question.kind === 'load' && (
            <p>
              {loaded?.kind === 'saved' ? (
                <>Save your changes to {quoted(loaded.name)} </>
              ) : (
                'Save your changes '
              )}
              before loading {quoted(question.to.name)}?
            </p>
          )}
          {question.kind === 'overwrite' && (
            <p>Overwrite {quoted(question.name)} with these values?</p>
          )}
          {question.kind === 'delete' && (
            <p>Delete {quoted(question.name)}? This can’t be undone.</p>
          )}
          {problem && <p className="text-amber-300">{problem}</p>}
          <div className="mt-1 flex gap-1">
            {question.kind === 'load' ? (
              <>
                <Choice onClick={garage.saveAndLoad} disabled={!canSave}>
                  Save
                </Choice>
                <Choice onClick={garage.loadWithoutSaving}>Don’t save</Choice>
              </>
            ) : (
              <Choice onClick={garage.confirm}>
                {question.kind === 'delete' ? 'Delete' : 'Overwrite'}
              </Choice>
            )}
            {cancel}
          </div>
        </>
      )}
    </div>
  )
}

/**
 * The name to save under. It takes the focus, so the driving keys rest until
 * Enter, Escape or a press elsewhere (see keyboard.ts).
 */
function NameField(props: { garage: Garage; problem: string | undefined; cancel: ReactNode }) {
  const { garage, problem, cancel } = props
  const [name, setName] = useState('')
  const field = useRef<HTMLInputElement>(null)

  // The sliders, buttons and the drive keep the focus from moving, so the browser
  // would not let go of the field by itself.
  useEffect(() => {
    const leave = (event: Event) => {
      if (event.target !== field.current) field.current?.blur()
    }
    window.addEventListener('pointerdown', leave, true)
    return () => window.removeEventListener('pointerdown', leave, true)
  }, [])

  return (
    <>
      <label htmlFor="setup-name-field">Name for this Setup</label>
      <input
        ref={field}
        id="setup-name-field"
        type="text"
        autoFocus
        autoComplete="off"
        spellCheck={false}
        value={name}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          // Enter may only be choosing a character in an input method.
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') void garage.submitName(name)
          if (event.key === 'Escape') garage.cancel()
        }}
        className="pointer-events-auto mt-0.5 block w-full rounded border border-white/20 bg-white/10 px-1 leading-5 select-text focus:border-sky-400 focus:outline-none"
      />
      {problem && (
        <p role="alert" className="mt-0.5 text-amber-300">
          {problem}
        </p>
      )}
      <div className="mt-1 flex gap-1">
        <Choice onClick={() => void garage.submitName(name)}>Save</Choice>
        {cancel}
      </div>
    </>
  )
}
