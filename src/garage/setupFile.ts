/**
 * The file Saved setups are exported to and imported from: what it holds, the
 * checks on one that comes back, and the names its setups get beside the ones
 * already here. A file may have been edited or made by another version, so all
 * of it goes through the same checks as what is read from the browser.
 */
import { controls, type TunedValues } from '../simulation/driveSession'
import {
  checkFormat,
  FORMAT,
  nameKey,
  nameShapeProblem,
  NAME_LENGTH,
  readStoredSetup,
  shorten,
  toStored,
  type Corrections,
  type Reading,
} from './storedSetup'

/** Room for thousands of setups. A larger file is something else. */
export const MAX_FILE_SIZE = 10_000_000

export interface FileSetup {
  name: string
  values: TunedValues
  corrections: Corrections
}

/** The text of the file that holds these setups, each in the form it is stored in. */
export const fileText = (setups: readonly { name: string; values: Readonly<TunedValues> }[]) =>
  JSON.stringify(
    {
      liontune: 'setups',
      format: FORMAT,
      setups: setups.map(({ name, values }) => toStored(name, values)),
    },
    null,
    2,
  )

/** With the date where the player is, so that a later backup doesn't look like an older one. */
export function fileName(date: Date) {
  const two = (part: number) => String(part).padStart(2, '0')
  const day = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
  return `liontune-setups-${day}.json`
}

/** A name from a file, kept to itself so that it can't turn the message around it. */
export const quoted = (name: string) => `“\u2068${name}\u2069”`

/** All of a file's setups, or why none of them is taken. */
export function readFileText(text: string): Reading<{ setups: FileSetup[] }> {
  const refused = (reason: string) => ({ ok: false, reason }) as const
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return refused('It isn’t a JSON file, or it is damaged.')
  }
  const ours =
    typeof data === 'object' && data !== null && (data as Record<string, unknown>).liontune
  if (ours !== 'setups') return refused('It doesn’t hold LIonTune setups.')
  const checked = checkFormat(data)
  if (!checked.ok) return checked
  if (!Array.isArray(checked.data.setups)) return refused('It is damaged.')

  const setups: FileSetup[] = []
  for (const [i, record] of (checked.data.setups as unknown[]).entries()) {
    // A Ready-made setup's name is allowed here: it gets a number.
    const read = readStoredSetup(record, nameShapeProblem)
    if (!read.ok) {
      const name = (record as { name?: unknown } | null)?.name
      const which =
        typeof name === 'string' && name.trim()
          ? `Setup ${i + 1}, ${quoted(shorten(name.trim(), NAME_LENGTH))},`
          : `Setup ${i + 1}`
      return refused(`${which} can’t be read. ${read.reason}`)
    }
    setups.push(read)
  }
  return { ok: true, setups }
}

/** A name with a number, such as “Drift (2)”, the name shortened if it would be too long. */
export function numberedName(name: string, number: number) {
  const suffix = ` (${number})`
  return shorten(name, NAME_LENGTH - suffix.length).trimEnd() + suffix
}

const valuesKey = (values: Readonly<TunedValues>) => controls.map(({ id }) => values[id]).join('|')

export interface Addition extends FileSetup {
  /** The key of its name, under which it is stored. */
  key: string
  /** It has a number, as its own name was taken. */
  renamed: boolean
}

/**
 * Which of a file's setups to add, and under what names. One whose values are
 * already here under its name, or under its name with a number, is left out, so
 * that importing a file again adds nothing.
 *
 * `here` has every name that is taken, by key, with its values unless its record
 * can't be read.
 */
export function planImport(
  setups: readonly FileSetup[],
  here: ReadonlyMap<string, Readonly<TunedValues> | undefined>,
) {
  const taken = new Set(here.keys())
  /** The keys holding each set of values. */
  const holding = new Map<string, string[]>()
  const hold = (values: string, key: string) => {
    const keys = holding.get(values)
    if (keys) keys.push(key)
    else holding.set(values, [key])
  }
  for (const [key, values] of here) if (values) hold(valuesKey(values), key)
  /** For each setup added, the name it has in the file. */
  const from = new Map<string, string>()
  /** The number to try next for each name. */
  const numbers = new Map<string, number>()
  const additions: Addition[] = []

  for (const setup of setups) {
    const { name, values } = setup
    const own = nameKey(name)
    const already = (holding.get(valuesKey(values)) ?? []).some((key) => {
      if (key === own) return true
      const number = Number(/\((\d+)\)$/.exec(key)?.[1])
      if (!(number >= 2) || nameKey(numberedName(name, number)) !== key) return false
      // One added from this file counts only if it had the same name in it: two
      // names in one file stay two setups.
      return !from.has(key) || from.get(key) === own
    })
    if (already) continue

    let given = name
    let key = own
    let number = numbers.get(own) ?? 2
    while (taken.has(key)) {
      given = numberedName(name, number++)
      key = nameKey(given)
    }
    numbers.set(own, number)
    taken.add(key)
    from.set(key, own)
    hold(valuesKey(values), key)
    additions.push({ ...setup, name: given, key, renamed: given !== name })
  }
  return { additions, skipped: setups.length - additions.length }
}

/** “a, b, c and 2 more”, so that a message about many stays short. */
export function few(items: readonly string[], most = 3) {
  const shown = items.slice(0, most).join(', ')
  return items.length > most ? `${shown} and ${items.length - most} more` : shown
}

/** What the player is told after an import. */
export function importNotices(additions: readonly Addition[], skipped: number) {
  const count = additions.length === 1 ? '1 setup' : `${additions.length} setups`
  const why = skipped > 0 ? ' as already here' : ''
  const notices = [`${count} added, ${skipped} skipped${why}.`]
  const names = (some: readonly Addition[]) => few(some.map(({ name }) => quoted(name)))

  const renamed = additions.filter((addition) => addition.renamed)
  if (renamed.length > 0) notices.push(`Numbered, as the name was taken: ${names(renamed)}.`)

  const corrected = (kind: keyof Corrections, what: string, then: string) => {
    const theirs = additions.filter(({ corrections }) => corrections[kind].length > 0)
    if (theirs.length === 0) return
    const which = [...new Set(theirs.flatMap(({ corrections }) => corrections[kind]))]
    notices.push(`${names(theirs)} had ${what} ${few(which)}. ${then}`)
  }
  corrected('missing', 'no value for', 'Stock values are used.')
  corrected('moved', 'values that aren’t allowed for', 'Moved to the nearest allowed.')
  return notices
}
