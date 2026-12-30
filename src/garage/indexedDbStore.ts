/** The setups kept in the browser's IndexedDB. The only part of the Garage that needs a browser. */
import type { SetupStore } from './setupStore'

const DATABASE = 'liontune'
const SAVED = 'saved'
const CURRENT = 'current'

export function createIndexedDbStore(): SetupStore {
  let database: Promise<IDBDatabase> | undefined

  function open() {
    database ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DATABASE, 1)
      request.onupgradeneeded = () => {
        request.result.createObjectStore(SAVED)
        request.result.createObjectStore(CURRENT)
      }
      request.onsuccess = () => {
        // A later version may change the database while this tab is still open.
        request.result.onversionchange = () => request.result.close()
        resolve(request.result)
      }
      request.onerror = () => reject(request.error)
    })
    return database
  }

  /** One transaction, done only when the browser has committed it. */
  async function run<T>(name: string, mode: IDBTransactionMode, work: (store: IDBObjectStore) => T) {
    const transaction = (await open()).transaction(name, mode)
    const result = work(transaction.objectStore(name))
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(transaction.error)
    })
    return result
  }

  return {
    async read() {
      const saved = await run(SAVED, 'readonly', (store) => ({
        keys: store.getAllKeys(),
        records: store.getAll(),
      }))
      const current = await run(CURRENT, 'readonly', (store) => store.get(CURRENT))
      return {
        saved: saved.keys.result.map((key, i) => [String(key), saved.records.result[i]]),
        current: current.result,
      }
    },
    async add(key, record) {
      try {
        await run(SAVED, 'readwrite', (store) => store.add(record, key))
        return true
      } catch (error) {
        if ((error as DOMException | null)?.name === 'ConstraintError') return false
        throw error
      }
    },
    async replace(key, record) {
      await run(SAVED, 'readwrite', (store) => store.put(record, key))
    },
    async remove(key) {
      await run(SAVED, 'readwrite', (store) => store.delete(key))
    },
    async writeCurrent(record) {
      await run(CURRENT, 'readwrite', (store) => store.put(record, CURRENT))
    },
    async setAside(record) {
      await run(CURRENT, 'readwrite', (store) => store.put(record, 'unreadable'))
    },
  }
}
