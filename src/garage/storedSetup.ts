/**
 * The form a Setup is kept in, and the checks on anything read back. Stored data
 * may be damaged, edited or written by another version, so it is `unknown` until
 * it has been through here. Only tuned values are kept, in SI units (ADR-0005).
 */
import {
  allowedValues,
  controls,
  readyMadeSetups,
  stockValues,
  type TunedValues,
} from '../simulation/driveSession'

/** Raised when stored values change their unit or meaning. A new value doesn't need it. */
export const FORMAT = 1
/** The longest name, in characters as a person counts them. */
export const NAME_LENGTH = 40

export interface StoredSetup {
  format: number
  name: string
  values: TunedValues
}

/** The controls whose stored values could not be taken as they were, by their names. */
export interface Corrections {
  /** Not stored, so now stock: the setup is older than the control. */
  missing: string[]
  /** Not allowed, so now the nearest value that is. */
  moved: string[]
}

export type Refusal = { ok: false; reason: string }
export type Reading<T> = ({ ok: true } & T) | Refusal

const characters = new Intl.Segmenter()
/** An emoji or a letter with its accent is one character. */
const charactersOf = (name: string) => Array.from(characters.segment(name), (part) => part.segment)

/** At most this many of a name's characters. */
export const shorten = (name: string, length: number) =>
  charactersOf(name).slice(0, length).join('')

/** A name as it is kept: without spaces at the ends, and each accent written one way. */
export const tidyName = (name: string) => name.trim().normalize('NFC')

/** Two names with the same key are the same name, whatever their capitals. */
export const nameKey = (name: string) => tidyName(name).toLowerCase()

/** Why this can't be a setup's name, whoever else has it. */
export function nameShapeProblem(name: string): string | undefined {
  const tidy = tidyName(name)
  if (!tidy) return 'Type a name.'
  if (/\p{Cc}/u.test(tidy)) return 'A name is one line of text.'
  if (charactersOf(tidy).length > NAME_LENGTH) {
    return `A name has at most ${NAME_LENGTH} characters.`
  }
}

/** Why a Saved setup can't have this name, apart from another one having it. */
export function nameProblem(name: string): string | undefined {
  const problem = nameShapeProblem(name)
  if (problem) return problem
  const tidy = tidyName(name)
  const taken = readyMadeSetups.find((choice) => nameKey(choice.name) === nameKey(tidy))
  if (taken) return `“${taken.name}” is a Ready-made setup’s name.`
}

const isRecord = (data: unknown): data is Record<string, unknown> =>
  typeof data === 'object' && data !== null && !Array.isArray(data)

const DAMAGED: Refusal = { ok: false, reason: 'It is damaged.' }

/** The format number of a record or a file, refused unless this version can read it. */
export function checkFormat(data: unknown): Reading<{ data: Record<string, unknown> }> {
  if (!isRecord(data) || !Number.isInteger(data.format) || Number(data.format) < 1) return DAMAGED
  if (Number(data.format) > FORMAT) {
    return { ok: false, reason: 'It was made by a newer version of LIonTune.' }
  }
  return { ok: true, data }
}

/**
 * Stored tuned values, made whole and allowed. Unknown keys are dropped. Data
 * with none of the values in it is refused rather than read as the Stock setup.
 */
export function readValues(
  data: unknown,
): Reading<{ values: TunedValues; corrections: Corrections }> {
  if (!isRecord(data) || !controls.some(({ id }) => Object.hasOwn(data, id))) return DAMAGED
  const given = Object.fromEntries(
    controls.map(({ id }) => [id, Object.hasOwn(data, id) ? data[id] : stockValues[id]]),
  ) as unknown as TunedValues
  const values = allowedValues(given)
  const corrections: Corrections = { missing: [], moved: [] }
  for (const { id, group, label } of controls) {
    const name = `${group}: ${label}`
    if (!Object.hasOwn(data, id)) corrections.missing.push(name)
    if (values[id] !== given[id]) corrections.moved.push(name)
  }
  return { ok: true, values, corrections }
}

export const toStored = (name: string, values: Readonly<TunedValues>): StoredSetup => ({
  format: FORMAT,
  name,
  values: { ...values },
})

/** A stored Saved setup, from the browser or a file. */
export function readStoredSetup(
  data: unknown,
  problemWith = nameProblem,
): Reading<{ name: string; values: TunedValues; corrections: Corrections }> {
  const checked = checkFormat(data)
  if (!checked.ok) return checked
  const { name, values } = checked.data
  if (typeof name !== 'string') return DAMAGED
  const problem = problemWith(name)
  if (problem) return { ok: false, reason: problem }
  const read = readValues(values)
  if (!read.ok) return read
  return { ...read, name: tidyName(name) }
}

/** What the player is told about corrected values, if any were. */
export function correctionNotices(name: string, { missing, moved }: Corrections): string[] {
  const notices = []
  if (missing.length > 0) {
    notices.push(`${name} had no value for ${missing.join(', ')}. Stock values are used.`)
  }
  if (moved.length > 0) {
    notices.push(
      `${name} had values that aren’t allowed. Moved to the nearest allowed: ${moved.join(', ')}.`,
    )
  }
  return notices
}
