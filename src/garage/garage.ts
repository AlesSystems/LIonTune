/**
 * The Garage model: the values the player has tuned, the Setups they can load and
 * save, and the way both reach the drive and the store. It is outside React and
 * the simulation, so that a change outlasts the panel and may come before the
 * drive has loaded. The questions it asks are part of its state, so that the
 * rules behind them hold whatever draws them.
 */
import {
  allowedValues,
  controls,
  enginePeaks,
  limitsOf,
  readyMadeSetups,
  stockValues,
  tunedSetup,
  tunedValues,
  type ControlId,
  type Drivetrain,
  type DriveSession,
  type PeakFigures,
  type TunedValues,
} from '../simulation/driveSession'
import {
  fileText,
  importNotices,
  MAX_FILE_SIZE,
  planImport,
  readFileText,
  type Addition,
} from './setupFile'
import type { SetupStore, StoredData } from './setupStore'
import {
  checkFormat,
  correctionNotices,
  FORMAT,
  nameKey,
  nameProblem,
  readStoredSetup,
  readValues,
  tidyName,
  toStored,
} from './storedSetup'

export type SetupKind = 'ready-made' | 'saved'

/** A Setup in the list, by name. */
export interface SetupName {
  kind: SetupKind
  name: string
}

export type Question =
  /** There are unsaved changes: save them, don't, or cancel the load. */
  | { kind: 'load'; to: SetupName }
  /** A name to save under, and what to load afterwards. */
  | { kind: 'name'; then?: SetupName }
  | { kind: 'overwrite'; name: string; then?: SetupName }
  | { kind: 'delete'; name: string }

export interface GarageState {
  /** In SI units. */
  values: Readonly<TunedValues>
  /** At the engine, with these values. */
  peaks: PeakFigures
  /** The Setup last loaded or saved. None once it has been deleted. */
  loaded: SetupName | undefined
  /** The values differ from that Setup's. */
  unsaved: boolean
  /** The Saved setups, by name. */
  saved: readonly string[]
  question: Question | undefined
  /** Why the answer to the question was refused. */
  problem: string | undefined
  /** Still reading what was stored. Nothing can be changed until then. */
  restoring: boolean
  /** Setups can be saved: the store has answered. */
  canSave: boolean
  /** Why Setups aren't being kept, if they aren't. */
  storageProblem: string | undefined
  /** Things the player should know, such as a value that was moved. */
  notices: readonly string[]
}

/** How long the store has to answer, in ms, before it counts as refusing. */
const GIVE_UP_AFTER = 2000

const NOT_KEPT = 'Setups can’t be kept: this browser refuses to store them.'
const NOT_STORED = 'Setups can’t be kept: the last change wasn’t stored.'

interface SavedSetup {
  name: string
  values: TunedValues
  notices: string[]
}

const same = (a: Readonly<TunedValues>, b: Readonly<TunedValues>) =>
  controls.every(({ id }) => a[id] === b[id])

const controlOf = (id: ControlId) => controls.find((control) => control.id === id)!

/**
 * One control's new value, in SI units, as near to the one wanted as the other
 * values allow. It moves no other value, so a gear stops short of its neighbour.
 */
function nearest(values: Readonly<TunedValues>, id: ControlId, wanted: number | Drivetrain) {
  const control = controlOf(id)
  if (control.kind === 'choice') return { [id]: wanted }
  const [min, max] = limitsOf(control, values)
  const given = Number(wanted)
  const shown = Number.isFinite(given) ? given : control.show(Number(stockValues[control.id]))
  return { [id]: control.store(Math.min(max, Math.max(min, shown))) }
}

const byName = (setups: Iterable<SavedSetup>) =>
  [...setups].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))

const readyMade = (name: string) => readyMadeSetups.find((choice) => choice.name === name)

/** Without a store the Garage works, and no Setup can be saved. */
export function createGarage(store?: SetupStore, giveUpAfter = GIVE_UP_AFTER) {
  let drive: DriveSession | undefined
  const listeners = new Set<() => void>()

  let values = tunedValues(readyMadeSetups[0]!.setup)
  /** The Setup last loaded or saved, with the values it had then. */
  let loaded: (SetupName & { values: TunedValues }) | undefined = {
    kind: 'ready-made',
    name: readyMadeSetups[0]!.name,
    values,
  }
  /** The Saved setups by the keys of their records. */
  const saved = new Map<string, SavedSetup>()
  let question: Question | undefined
  let problem: string | undefined
  let restoring = store !== undefined
  /** The store, once it has answered. */
  let kept: SetupStore | undefined
  let storageProblem = store ? undefined : NOT_KEPT
  let notices: string[] = []
  /** Saving or deleting. Other questions wait. */
  let busy = false
  /** How often Setups have been saved, deleted or imported. */
  let changes = 0
  const changed = () => {
    changes++
    busy = false
  }

  const unsaved = () => !loaded || !same(values, loaded.values)

  const stateNow = (): GarageState => ({
    values,
    peaks: state?.values === values ? state.peaks : enginePeaks(values),
    loaded: loaded && { kind: loaded.kind, name: loaded.name },
    unsaved: unsaved(),
    saved: byName(saved.values()).map(({ name }) => name),
    question,
    problem,
    restoring,
    canSave: kept !== undefined,
    storageProblem,
    notices,
  })
  let state: GarageState | undefined
  state = stateNow()

  const setup = () => tunedSetup(values)

  function publish() {
    state = stateNow()
    listeners.forEach((listener) => listener())
  }

  /** Fails if the store takes too long, so that nothing waits on it for ever. */
  function inTime<T>(answer: Promise<T>, within = giveUpAfter): Promise<T> {
    let timer: ReturnType<typeof setTimeout>
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('No answer')), within)
    })
    return Promise.race([answer, late]).finally(() => clearTimeout(timer))
  }

  /** The write of the current Setup now running, if one is. */
  let writing: Promise<void> | undefined
  /** It has changed since that write began. */
  let changedSince = false

  /**
   * Stores the current Setup at once, or when the write before has ended: one at
   * a time, and always ending with the latest.
   */
  function keepCurrent() {
    if (!kept) return
    changedSince = true
    writing ??= (async () => {
      while (changedSince) {
        changedSince = false
        const record = { format: FORMAT, values, loaded: loaded ?? null }
        let failed: string | undefined
        try {
          await inTime(kept.writeCurrent(record))
        } catch {
          failed = NOT_STORED
        }
        if (failed !== storageProblem) {
          storageProblem = failed
          publish()
        }
      }
      writing = undefined
    })()
  }

  /** A Live adjustment to the nearest allowed values. */
  function change(changes: Partial<TunedValues>) {
    if (restoring) return
    const next = allowedValues({ ...values, ...changes })
    if (same(next, values)) return
    values = next
    publish()
    drive?.adjust(setup())
    keepCurrent()
  }

  function find({ kind, name }: SetupName): SavedSetup | undefined {
    if (kind === 'saved') return saved.get(nameKey(name))
    const choice = readyMade(name)
    return choice && { name, values: tunedValues(choice.setup), notices: [] }
  }

  /** Loads a Setup, which Resets the Sedan. */
  function apply(to: SetupName) {
    const found = find(to)
    question = problem = undefined
    if (!found) return publish()
    values = { ...found.values }
    loaded = { kind: to.kind, name: found.name, values }
    notices = found.notices
    publish()
    drive?.changeSetup(setup())
    keepCurrent()
  }

  function ask(next: Question | undefined) {
    question = next
    problem = undefined
    publish()
  }

  /** Reads the Saved setups' records into the list, and says which can't be read. */
  function list(records: StoredData['saved']) {
    saved.clear()
    const refused: string[] = []
    for (const [key, record] of records) {
      const read = readStoredSetup(record)
      if (read.ok) {
        const { name, values, corrections } = read
        saved.set(key, { name, values, notices: correctionNotices(name, corrections) })
      } else refused.push(read.reason)
    }
    if (refused.length === 0) return []
    const count =
      refused.length === 1 ? '1 Saved setup can’t' : `${refused.length} Saved setups can’t`
    const listed = refused.length === 1 ? 'isn’t' : 'aren’t'
    // A reason is only worth the room when it goes for all of them.
    const reason = new Set(refused).size === 1 ? ` ${refused[0]}` : ''
    return [`${count} be read and ${listed} listed. Nothing has been deleted.${reason}`]
  }

  /**
   * Reads the Saved setups from the store again, as another tab may have changed
   * them. A read that a save or delete here has overtaken is dropped: it would
   * put the outdated list back. Gives which records can't be read.
   */
  async function readAgain() {
    const before = changes
    const { saved: records } = await inTime(kept!.read())
    return busy || changes !== before ? [] : list(records)
  }

  /** Brings back the current Setup from its record. */
  async function restoreCurrent(record: unknown) {
    if (record === undefined) return []
    const checked = checkFormat(record)
    const read = checked.ok ? readValues(checked.data.values) : checked
    if (!checked.ok || !read.ok) {
      await inTime(kept!.setAside(record)).catch(() => {})
      const reason = read.ok ? '' : ` ${read.reason}`
      return [`The Setup you were driving can’t be read, so this is the Stock setup.${reason}`]
    }
    values = read.values
    loaded = undefined
    const was = checked.data.loaded as { kind?: unknown; name?: unknown; values?: unknown } | null
    const base = readValues(was?.values)
    if (base.ok && typeof was?.name === 'string') {
      // The name as the list has it now. One deleted since is no longer loaded.
      const name =
        was.kind === 'saved' ? saved.get(nameKey(was.name))?.name : readyMade(was.name)?.name
      if (name !== undefined) {
        loaded = { kind: was.kind === 'saved' ? 'saved' : 'ready-made', name, values: base.values }
      }
    }
    drive?.changeSetup(setup())
    return correctionNotices('The Setup you were driving', read.corrections)
  }

  /** Saves the values under a name. False if it didn't, with the reason in `problem`. */
  async function write(name: string, replace: boolean) {
    const store = kept
    if (!store) return false
    const key = nameKey(name)
    const written = values
    const record = toStored(name, written)
    busy = true
    try {
      if (replace) await inTime(store.replace(key, record))
      else if (!(await inTime(store.add(key, record)))) {
        // Taken since the list was read: by another tab, or by a record that can't be read.
        notices = list((await inTime(store.read())).saved)
        const other = saved.get(key)
        if (other) question = { kind: 'overwrite', name, then: thenOf(question) }
        problem = other
          ? undefined
          : 'A Setup that can’t be read is kept under that name. Choose another.'
        return false
      }
      saved.set(key, { name, values: written, notices: [] })
      loaded = { kind: 'saved', name, values: written }
      problem = undefined
      keepCurrent()
      return true
    } catch {
      problem = `“${name}” wasn’t saved: the browser didn’t store it.`
      return false
    } finally {
      changed()
      publish()
    }
  }

  const thenOf = (asked: Question | undefined) =>
    asked && (asked.kind === 'name' || asked.kind === 'overwrite') ? asked.then : undefined

  function afterSaving(then: SetupName | undefined) {
    if (then) apply(then)
    else ask(undefined)
  }

  /** Nothing is loaded, saved or asked while the store is being read or written. */
  const waiting = () => restoring || busy

  function tell(next: string[]) {
    notices = next
    publish()
  }

  const notImported = (reason: string) => tell([`Nothing was imported. ${reason}`])

  /** Every name a file's setup can't take as it is, with the values held under it. */
  function namesTaken(records: StoredData['saved']) {
    const taken = new Map<string, TunedValues | undefined>(records.map(([key]) => [key, undefined]))
    for (const [key, { values }] of saved) taken.set(key, values)
    for (const { name, setup } of readyMadeSetups) taken.set(nameKey(name), tunedValues(setup))
    return taken
  }

  /**
   * Adds these setups to the store, all or none. It never replaces one, and never
   * says more was done than the store then shows.
   */
  async function addSetups(store: SetupStore, setups: Parameters<typeof planImport>[0]) {
    // Thousands of setups may take longer than one.
    const soon = <T>(answer: Promise<T>) => inTime(answer, giveUpAfter * 5)
    let additions: Addition[] = []
    let skipped = 0
    const done = (unreadable: string[] = []) => {
      for (const { key, name, values } of additions) saved.set(key, { name, values, notices: [] })
      tell([...importNotices(additions, skipped), ...unreadable])
    }
    const refused = () => notImported('The browser didn’t store the Setups.')
    // Again if another tab takes one of the names in between.
    for (let attempt = 0; attempt < 3; attempt++) {
      let data: StoredData
      try {
        data = await soon(store.read())
      } catch {
        return notImported('The browser’s storage couldn’t be read.')
      }
      const unreadable = list(data.saved)
      ;({ additions, skipped } = planImport(setups, namesTaken(data.saved)))
      const records = additions.map(
        ({ key, name, values }): [string, unknown] => [key, toStored(name, values)],
      )
      try {
        if (records.length === 0 || (await soon(store.addAll(records)))) return done(unreadable)
      } catch {
        // A store that was too slow may still have done it, so look.
        try {
          const now = new Map((await soon(store.read())).saved)
          const all = records.every(
            ([key, record]) => JSON.stringify(now.get(key)) === JSON.stringify(record),
          )
          return all ? done(unreadable) : refused()
        } catch {
          return tell([
            'The browser stopped answering, so the Setups may not have been imported. Load shows what is kept.',
          ])
        }
      }
    }
    refused()
  }

  /** Adds a file's setups to the Saved setups. The car and what is loaded stay. */
  async function importSetups(text: string) {
    if (waiting() || !kept) return
    const read = readFileText(text)
    if (!read.ok) return notImported(read.reason)
    busy = true
    try {
      await addSetups(kept, read.setups)
    } finally {
      changed()
      publish()
    }
  }

  return {
    /** A new object after each change, and the same one until then. */
    state: () => state!,
    /** The Setup being driven. */
    setup,
    /** Calls `listener` after each change. Returns a function that stops it. */
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    /**
     * Reads what was stored, which brings back the Saved setups and the Setup
     * being driven. It gives up on a store that refuses or doesn't answer.
     */
    async restore() {
      if (!store) return
      try {
        const data = await inTime(store.read())
        kept = store
        notices = list(data.saved)
        notices = [...notices, ...(await restoreCurrent(data.current))]
      } catch {
        storageProblem = NOT_KEPT
      }
      restoring = false
      publish()
    },
    /** Reads the list again. */
    async refresh() {
      if (!kept || waiting()) return
      try {
        const unreadable = await readAgain()
        if (unreadable.length > 0) notices = [...new Set([...notices, ...unreadable])]
        publish()
      } catch {
        // The list stays as it was last read.
      }
    },
    importSetups,
    /** Imports a file the player chose, without reading one that is far too large. */
    async importFile(file: { size: number; text(): Promise<string> }) {
      if (waiting() || !kept) return
      if (file.size > MAX_FILE_SIZE) {
        return notImported('The file is too large to hold LIonTune Setups (over 10 MB).')
      }
      let text: string
      try {
        text = await file.text()
      } catch {
        return notImported('The file couldn’t be opened.')
      }
      await importSetups(text)
    },
    /** The text of a file with every Saved setup, or nothing if there is none. */
    async exportSetups() {
      if (waiting() || !kept) return
      try {
        // As another tab may have saved or deleted some.
        const unreadable = await readAgain()
        if (unreadable.length > 0) notices = [...unreadable, 'The exported file leaves out what can’t be read.']
        publish()
      } catch {
        // The list as it was last read.
      }
      if (saved.size > 0) return fileText(byName(saved.values()))
    },
    /** Once the current Setup's last write has ended. */
    stored: async () => writing,
    /** One control's value: a number as shown, such as litres, or a choice. */
    set(id: ControlId, value: number | Drivetrain) {
      const control = controlOf(id)
      const rounded =
        control.kind === 'number' ? Number(Number(value).toFixed(control.decimals)) : value
      change(nearest(values, id, rounded))
    },
    /** Returns these controls to the Stock setup's values. */
    backToStock(ids: readonly ControlId[]) {
      const stock: Partial<TunedValues> = Object.fromEntries(ids.map((id) => [id, stockValues[id]]))
      const wanted = { ...values, ...stock }
      if (same(wanted, allowedValues(wanted))) return change(stock)
      // A gear whose neighbours are in the way goes only as near as they allow.
      let next = values
      for (const id of ids) {
        const control = controlOf(id)
        const target =
          control.kind === 'number' ? control.show(Number(stockValues[id])) : stockValues[id]
        next = { ...next, ...nearest(next, id, target as number | Drivetrain) }
      }
      change(next)
    },
    /** Loads a Setup from the list, asking first if there are unsaved changes. */
    load(to: SetupName) {
      if (waiting() || !find(to)) return
      if (unsaved()) ask({ kind: 'load', to })
      else apply(to)
    },
    /** Saves the changes to the Saved setup being driven, or asks for a name. */
    save() {
      if (waiting() || !kept) return
      if (loaded?.kind === 'saved' && unsaved()) ask({ kind: 'overwrite', name: loaded.name })
      else ask({ kind: 'name' })
    },
    /** Asks for a new name. */
    saveAs() {
      if (!waiting() && kept) ask({ kind: 'name' })
    },
    /** The name typed. Another Saved setup's name asks to overwrite it. */
    async submitName(typed: string) {
      if (waiting() || question?.kind !== 'name') return
      const { then } = question
      problem = nameProblem(typed)
      if (problem) return publish()
      const name = tidyName(typed)
      if (saved.has(nameKey(name))) return ask({ kind: 'overwrite', name, then })
      if (await write(name, false)) afterSaving(then)
    },
    /** To the question about unsaved changes: save them, then load. */
    async saveAndLoad() {
      if (waiting() || question?.kind !== 'load' || !kept) return
      const { to } = question
      if (loaded?.kind !== 'saved') return ask({ kind: 'name', then: to })
      // Nothing is loaded if the save fails.
      if (await write(loaded.name, true)) apply(to)
    },
    /** To the question about unsaved changes: load and lose them. */
    loadWithoutSaving() {
      if (!waiting() && question?.kind === 'load') apply(question.to)
    },
    /** Asks before deleting a Saved setup. */
    askDelete(name: string) {
      if (!waiting() && saved.has(nameKey(name))) ask({ kind: 'delete', name })
    },
    /** To the question about overwriting or deleting. */
    async confirm() {
      if (waiting() || !kept) return
      if (question?.kind === 'overwrite') {
        const { name, then } = question
        if (await write(name, true)) afterSaving(then)
      } else if (question?.kind === 'delete') {
        const { name } = question
        const key = nameKey(name)
        busy = true
        try {
          await inTime(kept.remove(key))
          saved.delete(key)
          // The values stay as they are, as changes that nothing holds.
          if (loaded?.kind === 'saved' && nameKey(loaded.name) === key) {
            loaded = undefined
            keepCurrent()
          }
          question = problem = undefined
        } catch {
          problem = `“${name}” wasn’t deleted: the browser didn’t change its storage.`
        }
        changed()
        publish()
      }
    },
    cancel() {
      if (!busy) ask(undefined)
    },
    dismissNotices() {
      notices = []
      publish()
    },
    /** Once the drive has loaded. */
    connect(session: DriveSession) {
      drive = session
      session.changeSetup(setup())
    },
  }
}

export type Garage = ReturnType<typeof createGarage>
