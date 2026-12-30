import { afterEach, describe, expect, test, vi } from 'vitest'
import { createGarage, type Garage } from '../src/garage/garage'
import { fileName, MAX_FILE_SIZE, numberedName } from '../src/garage/setupFile'
import { createMemoryStore, type SetupStore } from '../src/garage/setupStore'
import { nameKey, toStored } from '../src/garage/storedSetup'
import { createDriveSession, stockSetup, stockValues } from '../src/simulation/driveSession'
import { accelerate, named, record } from './driving'

/** A garage as the page opens it, on what the store holds. */
async function open(store: SetupStore = createMemoryStore()) {
  const garage = createGarage(store, 50)
  await garage.restore()
  return garage
}

async function saveAs(garage: Garage, name: string) {
  garage.saveAs()
  await garage.submitName(name)
}

/** Saves a Setup with this displacement under this name. */
async function keep(garage: Garage, name: string, litres: number) {
  garage.set('displacement', litres)
  await saveAs(garage, name)
}

const stored = (name: string, litres = 2) =>
  toStored(name, { ...stockValues, displacement: litres / 1000 })

const file = (setups: unknown[], head: object = { liontune: 'setups', format: 1 }) =>
  JSON.stringify({ ...head, setups })

/** Each Saved setup's displacement by its name. */
async function kept(store: SetupStore) {
  return Object.fromEntries(
    (await store.read()).saved.map(([, data]) => {
      const { name, values } = data as ReturnType<typeof stored>
      return [name, Math.round(values.displacement * 10_000) / 10]
    }),
  )
}

const said = (garage: Garage) => garage.state().notices.join(' ').replace(/[\u2068\u2069]/g, '')

afterEach(() => {
  vi.useRealTimers()
})

describe('exporting', () => {
  test('gives nothing without a Saved setup', async () => {
    expect(await (await open()).exportSetups()).toBeUndefined()
    expect(await createGarage().exportSetups()).toBeUndefined()
  })

  test('has every Saved setup, as stored, and nothing else', async () => {
    const store = createMemoryStore()
    const garage = await open(store)
    await keep(garage, 'Drift', 2.7)
    await keep(garage, 'Alps', 3)
    garage.set('boostPressure', 1)
    const text = (await garage.exportSetups())!
    const records = Object.fromEntries((await store.read()).saved)
    expect(JSON.parse(text)).toStrictEqual({
      liontune: 'setups',
      format: 1,
      setups: [records.alps, records.drift],
    })
  })

  test('has what another tab saved, and says which can’t be read', async () => {
    const store = createMemoryStore()
    const garage = await open(store)
    await store.add('theirs', stored('Theirs', 3))
    await store.add('future', { ...stored('Future'), format: 2 })
    const text = (await garage.exportSetups())!
    expect((JSON.parse(text).setups as { name: string }[]).map(({ name }) => name)).toEqual([
      'Theirs',
    ])
    expect(said(garage)).toContain('1 Saved setup can’t be read')
    expect(said(garage)).toContain('The exported file leaves out what can’t be read.')
  })

  test('names the file by the local date', () => {
    expect(fileName(new Date(2026, 11, 30, 23, 59))).toBe('liontune-setups-2026-12-30.json')
    expect(fileName(new Date(2027, 0, 5, 0, 1))).toBe('liontune-setups-2027-01-05.json')
  })
})

describe('importing into an empty list', () => {
  test('gives identical Setups and an identical drive, and a second time nothing', async () => {
    const from = createMemoryStore()
    const source = await open(from)
    source.set('displacement', 2.7)
    source.set('boostPressure', 0.85)
    source.set('gear2', 2.45)
    source.set('drivetrain', 'AWD')
    await saveAs(source, 'Drift')
    // Twice the same values, under two names: both stay.
    await saveAs(source, 'Drift (2)')
    await keep(source, '<img src=x onerror=alert(1)>', 3.3)
    await keep(source, '__proto__', 1.2)
    const text = (await source.exportSetups())!

    const to = createMemoryStore()
    const garage = await open(to)
    await garage.importSetups(text)
    const inKeyOrder = async (store: SetupStore) => Object.fromEntries((await store.read()).saved)
    expect(await inKeyOrder(to)).toStrictEqual(await inKeyOrder(from))
    expect(garage.state().saved).toEqual(source.state().saved)
    expect(said(garage)).toBe('4 setups added, 0 skipped.')
    expect(await garage.exportSetups()).toBe(text)

    await garage.importSetups(text)
    expect(said(garage)).toBe('0 setups added, 4 skipped as already here.')
    expect((await to.read()).saved).toHaveLength(4)

    source.load({ kind: 'saved', name: 'Drift' })
    source.loadWithoutSaving()
    garage.load({ kind: 'saved', name: 'Drift' })
    const drive = async (from: Garage) =>
      record(await createDriveSession(from.setup()), accelerate, 180)
    expect(await drive(garage)).toStrictEqual(await drive(source))
  })

  test('never changes the car, what is loaded or the unsaved mark', async () => {
    const garage = await open()
    const session = await createDriveSession(stockSetup)
    garage.connect(session)
    const changed = vi.spyOn(session, 'changeSetup')
    const adjusted = vi.spyOn(session, 'adjust')
    garage.set('displacement', 3)
    adjusted.mockClear()
    const before = garage.state()
    await garage.importSetups(file([stored('Stock', 3.5), stored('Drift', 2.5)]))
    expect(garage.state()).toMatchObject({
      values: before.values,
      loaded: before.loaded,
      unsaved: true,
      question: undefined,
      saved: ['Drift', 'Stock (2)'],
    })
    expect([changed.mock.calls, adjusted.mock.calls]).toEqual([[], []])
  })

  test('takes a Ready-made setup’s own values under its name as already here', async () => {
    const store = createMemoryStore()
    const garage = await open(store)
    await garage.importSetups(
      file([stored('stock'), toStored('Turbo RWD', { ...stockValues, boostPressure: 100_000 })]),
    )
    expect(named('Turbo RWD').boostPressure).toBe(100_000)
    expect(await kept(store)).toEqual({})
    expect(said(garage)).toBe('0 setups added, 2 skipped as already here.')
  })
})

describe('a name that is taken', () => {
  test('is skipped with the same values, whatever its capitals', async () => {
    const store = createMemoryStore()
    const garage = await open(store)
    await keep(garage, 'Drift', 2.5)
    await garage.importSetups(file([stored('DRIFT', 2.5)]))
    expect(await kept(store)).toEqual({ Drift: 2.5 })
    expect(said(garage)).toBe('0 setups added, 1 skipped as already here.')
  })

  test('gets the next free number with other values, and only once', async () => {
    const store = createMemoryStore()
    const garage = await open(store)
    await keep(garage, 'Drift', 2.5)
    await keep(garage, 'drift (2)', 2.6)
    const text = file([stored('Drift', 3)])
    await garage.importSetups(text)
    expect(await kept(store)).toEqual({ Drift: 2.5, 'drift (2)': 2.6, 'Drift (3)': 3 })
    expect(said(garage)).toContain('Numbered, as the name was taken: “Drift (3)”.')
    await garage.importSetups(text)
    expect(Object.keys(await kept(store))).toHaveLength(3)
  })

  test('is compared with its numbered setups, past a gap in the numbers', async () => {
    const store = createMemoryStore()
    const garage = await open(store)
    await keep(garage, 'Drift', 2.5)
    await keep(garage, 'Drift (3)', 3)
    await garage.importSetups(file([stored('Drift', 3)]))
    expect(Object.keys(await kept(store))).toHaveLength(2)
  })

  test('counts earlier ones in the file, and a second import adds nothing', async () => {
    const store = createMemoryStore()
    const garage = await open(store)
    await keep(garage, 'Drift', 2.5)
    const text = file([
      stored('Drift', 3),
      stored('drift', 3),
      stored('Drift', 3.5),
      stored('Drift', 3),
      stored('Drift (2)', 3.6),
    ])
    await garage.importSetups(text)
    const names = { Drift: 2.5, 'Drift (2)': 3, 'Drift (3)': 3.5, 'Drift (2) (2)': 3.6 }
    expect(await kept(store)).toEqual(names)
    expect(said(garage)).toContain('3 setups added, 2 skipped')
    await garage.importSetups(text)
    expect(await kept(store)).toEqual(names)
    expect(said(garage)).toBe('0 setups added, 5 skipped as already here.')
  })

  test('counts records that can’t be read and those of another tab', async () => {
    const store = createMemoryStore()
    const garage = await open(store)
    await store.add('drift', { ...stored('Drift'), format: 2 })
    await store.add('drift (2)', stored('Drift (2)', 2.4))
    await garage.importSetups(file([stored('Drift', 3)]))
    const records = Object.fromEntries((await store.read()).saved)
    expect(Object.keys(records)).toEqual(['drift', 'drift (2)', 'drift (3)'])
    expect(records.drift).toEqual({ ...stored('Drift'), format: 2 })
    expect(said(garage)).toContain('1 Saved setup can’t be read')
  })

  test('is shortened to leave room for the number, by characters as counted', async () => {
    const long = '🚗'.repeat(40)
    expect(numberedName(long, 2)).toBe(`${'🚗'.repeat(36)} (2)`)
    expect(numberedName(long, 10)).toBe(`${'🚗'.repeat(35)} (10)`)
    const store = createMemoryStore()
    const garage = await open(store)
    await keep(garage, long, 2.5)
    const text = file([stored(long, 3)])
    await garage.importSetups(text)
    await garage.importSetups(text)
    expect(await kept(store)).toEqual({ [long]: 2.5, [numberedName(long, 2)]: 3 })
  })

  test('is looked for again if another tab takes it during the import', async () => {
    const memory = createMemoryStore()
    let taken = false
    const store: SetupStore = {
      ...memory,
      async addAll(records) {
        if (!taken) {
          taken = true
          await memory.add('drift', stored('Drift', 2.2))
        }
        return memory.addAll(records)
      },
    }
    const garage = await open(store)
    await garage.importSetups(file([stored('Drift', 3)]))
    expect(await kept(memory)).toEqual({ Drift: 2.2, 'Drift (2)': 3 })
    expect(garage.state().saved).toEqual(['Drift', 'Drift (2)'])
  })
})

describe('a file that is refused', () => {
  const good = stored('Good', 3)
  test.each([
    ['not JSON', 'Drift{', 'It isn’t a JSON file, or it is damaged.'],
    ['nested without end', '['.repeat(1_000_000), 'It isn’t a JSON file, or it is damaged.'],
    ['not ours', '{"format":1,"setups":[]}', 'It doesn’t hold LIonTune setups.'],
    ['a list', JSON.stringify([good]), 'It doesn’t hold LIonTune setups.'],
    ['null', 'null', 'It doesn’t hold LIonTune setups.'],
    [
      'ours only by __proto__',
      '{"__proto__":{"liontune":"setups","format":1},"setups":[]}',
      'It doesn’t hold LIonTune setups.',
    ],
    ['newer', file([good], { liontune: 'setups', format: 2 }), 'made by a newer version'],
    ['without a format', file([good], { liontune: 'setups' }), 'It is damaged.'],
    ['without a list', '{"liontune":"setups","format":1,"setups":{}}', 'It is damaged.'],
    [
      'with a newer setup',
      file([good, { ...good, name: 'Next', format: 2 }]),
      'Setup 2, “Next”, can’t be read. It was made by a newer version of LIonTune.',
    ],
    ['with an empty entry', file([good, null]), 'Setup 2 can’t be read. It is damaged.'],
    [
      'with a name too long',
      file([good, { ...good, name: 'x'.repeat(41) }]),
      `Setup 2, “${'x'.repeat(40)}”, can’t be read. A name has at most 40 characters.`,
    ],
    ['with a name of two lines', file([{ ...good, name: 'a\nb' }]), 'A name is one line of text.'],
    ['with no values', file([good, { format: 1, name: 'No', values: {} }]), 'It is damaged.'],
  ])('%s: nothing changes, and the reason is given', async (_, text, reason) => {
    const store = createMemoryStore()
    const garage = await open(store)
    await garage.importSetups(text)
    expect(said(garage)).toMatch(/^Nothing was imported\. /)
    expect(said(garage)).toContain(reason)
    expect(await kept(store)).toEqual({})
    expect(garage.state().saved).toEqual([])
  })

  test('too large a file is not even read', async () => {
    const garage = await open()
    const text = vi.fn(async () => file([good]))
    await garage.importFile({ size: MAX_FILE_SIZE + 1, text })
    expect(said(garage)).toContain('too large')
    expect(text).not.toHaveBeenCalled()
    await garage.importFile({ size: 1, text })
    expect(garage.state().saved).toEqual(['Good'])
  })

  test('a file that can’t be opened', async () => {
    const garage = await open()
    await garage.importFile({ size: 1, text: () => Promise.reject(new Error('gone')) })
    expect(said(garage)).toContain('couldn’t be opened')
  })
})

describe('values from a file', () => {
  test('are filled and moved as stored ones are, with a short message', async () => {
    const store = createMemoryStore()
    const garage = await open(store)
    const setups = Array.from({ length: 30 }, (_, i) => ({
      format: 1,
      name: `Car ${i + 1}`,
      values: { displacement: 0.009, gear1: 'short', extra: 1 },
    }))
    const text = file(setups)
    await garage.importSetups(text)
    const [, first] = (await store.read()).saved[0]!
    expect(first).toStrictEqual(toStored('Car 1', { ...stockValues, displacement: 0.004 }))
    expect(garage.state().notices).toHaveLength(3)
    expect(said(garage)).toContain('“Car 1”, “Car 2”, “Car 3” and 27 more had no value for')
    expect(said(garage)).toContain('had values that aren’t allowed for Engine: Displacement')
    expect(said(garage).length).toBeLessThan(500)
    await garage.importSetups(text)
    expect(said(garage)).toBe('0 setups added, 30 skipped as already here.')
  })
})

describe('a store that doesn’t work', () => {
  test('that can’t be used at all takes no import', async () => {
    const store = { ...createMemoryStore(), read: () => Promise.reject(new Error('refused')) }
    const garage = await open(store)
    await garage.importSetups(file([stored('Drift')]))
    expect(garage.state()).toMatchObject({ saved: [], notices: [], canSave: false })
  })

  test.each([
    ['refuses', () => Promise.reject(new Error('quota'))],
    ['never answers', () => new Promise<boolean>(() => {})],
  ])('that %s to add: says so, and nothing is added', async (_, addAll) => {
    const memory = createMemoryStore()
    const garage = await open({ ...memory, addAll })
    await garage.importSetups(file([stored('A'), stored('B', 3)]))
    expect(said(garage)).toBe('Nothing was imported. The browser didn’t store the setups.')
    expect(await kept(memory)).toEqual({})
    expect(garage.state().saved).toEqual([])
    // Other questions don't wait on it for ever.
    garage.saveAs()
    expect(garage.state().question).toEqual({ kind: 'name' })
  })

  test('that stored them after all says they were added', async () => {
    const memory = createMemoryStore()
    const garage = await open({
      ...memory,
      async addAll(records) {
        await memory.addAll(records)
        throw new Error('late')
      },
    })
    await garage.importSetups(file([stored('A', 3)]))
    expect(said(garage)).toBe('1 setup added, 0 skipped.')
    expect(garage.state().saved).toEqual(['A'])
  })

  test('that stops answering: it doesn’t claim either way', async () => {
    const memory = createMemoryStore()
    let broken = false
    const garage = await open({
      ...memory,
      read: () => (broken ? Promise.reject(new Error('gone')) : memory.read()),
      addAll: () => {
        broken = true
        return Promise.reject(new Error('gone'))
      },
    })
    await garage.importSetups(file([stored('A')]))
    expect(said(garage)).toContain('may not have been imported')
  })

  test('adds all of a file or none', async () => {
    const store = createMemoryStore()
    await store.add('b', stored('B'))
    const records: [string, unknown][] = [
      ['a', stored('A')],
      [nameKey('B'), stored('B')],
    ]
    expect(await store.addAll(records)).toBe(false)
    expect((await store.read()).saved).toHaveLength(1)
  })
})
