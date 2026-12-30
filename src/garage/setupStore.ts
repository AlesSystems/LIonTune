/**
 * Where setups are kept: one record for each Saved setup, under the key of its
 * name, so that two open tabs don't erase each other's, and one for the current
 * Setup. The Garage checks everything it reads back.
 */

export interface StoredData {
  /** Each Saved setup's record under its key. */
  saved: [key: string, record: unknown][]
  /** The current Setup's record, or undefined on a first visit. */
  current: unknown
}

export interface SetupStore {
  read(): Promise<StoredData>
  /** Stores a new record. False, with nothing changed, if the key is taken. */
  add(key: string, record: unknown): Promise<boolean>
  /** Stores new records, all or none. False, with nothing changed, if a key is taken. */
  addAll(records: [key: string, record: unknown][]): Promise<boolean>
  /** Stores a record, replacing the one under the key. */
  replace(key: string, record: unknown): Promise<void>
  remove(key: string): Promise<void>
  writeCurrent(record: unknown): Promise<void>
  /** Keeps a current record that can't be read, before another takes its place. */
  setAside(record: unknown): Promise<void>
}

/** A store that lasts as long as the page, for the tests. It copies, as a browser's does. */
export function createMemoryStore() {
  const saved = new Map<string, unknown>()
  let current: unknown
  let aside: unknown
  return {
    async read(): Promise<StoredData> {
      return structuredClone({ saved: [...saved], current })
    },
    async add(key: string, record: unknown) {
      if (saved.has(key)) return false
      saved.set(key, structuredClone(record))
      return true
    },
    async addAll(records: [string, unknown][]) {
      if (records.some(([key]) => saved.has(key))) return false
      for (const [key, record] of records) saved.set(key, structuredClone(record))
      return true
    },
    async replace(key: string, record: unknown) {
      saved.set(key, structuredClone(record))
    },
    async remove(key: string) {
      saved.delete(key)
    },
    async writeCurrent(record: unknown) {
      current = structuredClone(record)
    },
    async setAside(record: unknown) {
      aside = structuredClone(record)
    },
    /** What was set aside, which the Garage never reads. */
    aside: () => aside,
  }
}
