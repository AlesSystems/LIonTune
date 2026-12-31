import { afterEach, describe, expect, test, vi } from 'vitest'
import { createGarage, type Garage } from '../src/garage/garage'
import { createMemoryStore, type SetupStore } from '../src/garage/setupStore'
import { nameKey, readStoredSetup, toStored } from '../src/garage/storedSetup'
import {
  createDriveSession,
  stockSetup,
  stockValues,
  type DriveSession,
} from '../src/simulation/driveSession'
import { accelerate, named, none, now, record, step } from './driving'

type Store = ReturnType<typeof createMemoryStore>

/** A garage as the page opens it, on what the store holds. */
async function open(store: SetupStore = createMemoryStore()) {
  const garage = createGarage(store)
  await garage.restore()
  return garage
}

/** Saves the Setup under a new name. */
async function saveAs(garage: Garage, name: string) {
  garage.saveAs()
  await garage.submitName(name)
}

const ready = (name: string) => ({ kind: 'ready-made', name }) as const
const mine = (name: string) => ({ kind: 'saved', name }) as const

const tune = (garage: Garage) => {
  garage.set('displacement', 2.7)
  garage.set('boostPressure', 0.85)
  garage.set('peakTorqueSpeed', 5100)
  garage.set('gear2', 2.45)
  garage.set('drivetrain', 'AWD')
}

const litres = (garage: Garage) => garage.state().values.displacement * 1000

const records = async (store: SetupStore) => Object.fromEntries((await store.read()).saved)

/** A store whose methods fail, or never answer, when asked to. */
function faulty(store: Store = createMemoryStore()) {
  const fault: { on?: keyof SetupStore; how?: 'refuse' | 'hang' } = {}
  const wrapped = Object.fromEntries(
    (['read', 'add', 'addAll', 'replace', 'remove', 'writeCurrent', 'setAside'] as const).map((method) => [
      method,
      (...given: [string, unknown]) => {
        if (fault.on === method) {
          return fault.how === 'hang'
            ? new Promise(() => {})
            : Promise.reject(new Error('refused'))
        }
        return (store[method] as (...args: unknown[]) => unknown)(...given)
      },
    ]),
  ) as unknown as SetupStore
  return { store: wrapped, fault }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('a first visit', () => {
  test('starts with the Stock setup, saved and with no Saved setups', async () => {
    const garage = await open()
    expect(garage.setup()).toStrictEqual({ ...stockSetup })
    expect(garage.state()).toMatchObject({
      loaded: ready('Stock'),
      unsaved: false,
      saved: [],
      canSave: true,
      storageProblem: undefined,
      notices: [],
    })
  })

  test('changes nothing while the store is still being read', async () => {
    const garage = createGarage(createMemoryStore())
    garage.set('displacement', 3)
    garage.load(ready('Turbo RWD'))
    expect(garage.state().restoring).toBe(true)
    expect(garage.setup()).toStrictEqual({ ...stockSetup })
  })
})

describe('saving', () => {
  test('a new name keeps the values under it and clears the unsaved mark', async () => {
    const store = createMemoryStore()
    const garage = await open(store)
    tune(garage)
    garage.save()
    expect(garage.state().question).toEqual({ kind: 'name' })
    await garage.submitName('  Drift  ')
    expect(garage.state()).toMatchObject({
      loaded: mine('Drift'),
      unsaved: false,
      saved: ['Drift'],
      question: undefined,
    })
    expect(await records(store)).toStrictEqual({
      drift: { format: 1, name: 'Drift', values: { ...garage.state().values } },
    })
  })

  test.each([
    ['', /Type a name/],
    ['   ', /Type a name/],
    ['x'.repeat(41), /at most 40/],
    ['🚗'.repeat(41), /at most 40/],
    ['stock', /Ready-made/],
    [' TURBO awd ', /Ready-made/],
    ['two\nlines', /one line/],
  ])('refuses the name %j with a reason', async (name, reason) => {
    const store = createMemoryStore()
    const garage = await open(store)
    await saveAs(garage, name)
    expect(garage.state().problem).toMatch(reason)
    expect(garage.state().question).toEqual({ kind: 'name' })
    expect(await records(store)).toEqual({})
  })

  test.each(['x', 'x'.repeat(40), '🚗'.repeat(40), '👨‍👩‍👧'.repeat(40), '<img src=x>'])(
    'takes the name %j',
    async (name) => {
      const garage = await open()
      await saveAs(garage, name)
      expect(garage.state().saved).toEqual([name])
    },
  )

  test('another Saved setup’s name, whatever its capitals, asks to overwrite', async () => {
    const store = createMemoryStore()
    const garage = await open(store)
    await saveAs(garage, 'Drift')
    tune(garage)
    await saveAs(garage, 'DRIFT')
    expect(garage.state().question).toEqual({ kind: 'overwrite', name: 'DRIFT' })
    garage.cancel()
    expect((await records(store)).drift).toEqual(toStored('Drift', stockValues))
    expect(garage.state().unsaved).toBe(true)
    await saveAs(garage, 'DRIFT')
    await garage.confirm()
    expect(await records(store)).toStrictEqual({
      drift: toStored('DRIFT', garage.state().values),
    })
    expect(garage.state()).toMatchObject({ saved: ['DRIFT'], unsaved: false })
  })

  test('the Saved setup being driven is overwritten after confirming', async () => {
    const store = createMemoryStore()
    const garage = await open(store)
    await saveAs(garage, 'Drift')
    garage.set('displacement', 3)
    garage.save()
    expect(garage.state().question).toEqual({ kind: 'overwrite', name: 'Drift' })
    expect((await records(store)).drift).toEqual(toStored('Drift', stockValues))
    await garage.confirm()
    expect((await records(store)).drift).toEqual(toStored('Drift', garage.state().values))
    expect(garage.state().unsaved).toBe(false)
  })

  test('the list has the Saved setups by name, and keeps as many as saved', async () => {
    const garage = await open()
    for (const name of ['beta', 'Run 10', 'Alpha', 'Run 2']) await saveAs(garage, name)
    expect(garage.state().saved).toEqual(['Alpha', 'beta', 'Run 2', 'Run 10'])
  })

  test('two open tabs keep each other’s setups, and a name taken by one asks', async () => {
    const store = createMemoryStore()
    const [one, two] = [await open(store), await open(store)]
    await saveAs(one, 'First')
    await saveAs(two, 'Second')
    expect(Object.keys(await records(store))).toEqual(['first', 'second'])
    two.set('displacement', 3)
    await saveAs(two, 'third')
    await saveAs(one, 'Third')
    expect(one.state().question).toEqual({ kind: 'overwrite', name: 'Third' })
    expect((await records(store)).third).toMatchObject({ values: { displacement: 0.003 } })
    await one.refresh()
    expect(one.state().saved).toEqual(['First', 'Second', 'third'])
  })
})

describe('unsaved changes', () => {
  test('go when a value is moved back to what was loaded', async () => {
    const garage = await open()
    garage.load(ready('Turbo RWD'))
    garage.set('boostPressure', 1.5)
    expect(garage.state().unsaved).toBe(true)
    garage.set('boostPressure', 1)
    expect(garage.state().unsaved).toBe(false)
  })

  test('are compared with what was loaded after a reload too', async () => {
    const store = createMemoryStore()
    const garage = await open(store)
    await saveAs(garage, 'Drift')
    garage.set('displacement', 3)
    await garage.stored()
    const again = await open(store)
    expect(again.state()).toMatchObject({ loaded: mine('Drift'), unsaved: true })
    expect(litres(again)).toBeCloseTo(3, 9)
    again.set('displacement', 2)
    expect(again.state().unsaved).toBe(false)
  })
})

describe('loading', () => {
  async function changed(store: SetupStore = createMemoryStore()) {
    const garage = await open(store)
    await saveAs(garage, 'Drift')
    garage.set('displacement', 3)
    return garage
  }

  test('without changes is at once', async () => {
    const garage = await open()
    garage.load(ready('Turbo AWD'))
    expect(garage.state().question).toBeUndefined()
    expect(garage.setup()).toStrictEqual({ ...named('Turbo AWD') })
  })

  test('with changes asks, and cancelling changes nothing', async () => {
    const store = createMemoryStore()
    const garage = await changed(store)
    garage.load(ready('Turbo RWD'))
    expect(garage.state().question).toEqual({ kind: 'load', to: ready('Turbo RWD') })
    garage.cancel()
    expect(garage.state()).toMatchObject({ loaded: mine('Drift'), unsaved: true })
    expect(litres(garage)).toBeCloseTo(3, 9)
    expect((await records(store)).drift).toEqual(toStored('Drift', stockValues))
  })

  test('with changes can leave them unsaved', async () => {
    const store = createMemoryStore()
    const garage = await changed(store)
    garage.load(ready('Turbo RWD'))
    garage.loadWithoutSaving()
    expect(garage.setup()).toStrictEqual({ ...named('Turbo RWD') })
    expect((await records(store)).drift).toEqual(toStored('Drift', stockValues))
  })

  test('with changes can save them to the Saved setup being driven first', async () => {
    const store = createMemoryStore()
    const garage = await changed(store)
    garage.load(ready('Stock'))
    await garage.saveAndLoad()
    expect((await records(store)).drift).toMatchObject({ values: { displacement: 0.003 } })
    expect(garage.state()).toMatchObject({ loaded: ready('Stock'), unsaved: false })
    expect(garage.setup()).toStrictEqual({ ...stockSetup })
  })

  test('with changes to a Ready-made setup, saving asks for a name, then loads', async () => {
    const store = createMemoryStore()
    const garage = await open(store)
    garage.set('displacement', 3)
    garage.load(ready('Turbo RWD'))
    await garage.saveAndLoad()
    expect(garage.state().question).toEqual({ kind: 'name', then: ready('Turbo RWD') })
    expect(litres(garage)).toBeCloseTo(3, 9)
    await garage.submitName('Big')
    expect((await records(store)).big).toMatchObject({ values: { displacement: 0.003 } })
    expect(garage.state().loaded).toEqual(ready('Turbo RWD'))
  })

  test('the Setup being driven, with changes, brings its values back after asking', async () => {
    const garage = await changed()
    garage.load(mine('Drift'))
    expect(garage.state().question?.kind).toBe('load')
    garage.loadWithoutSaving()
    expect(litres(garage)).toBeCloseTo(2, 9)
    expect(garage.state().unsaved).toBe(false)
  })

  test('does not happen if saving first fails', async () => {
    const { store, fault } = faulty()
    const garage = await changed(store)
    fault.on = 'replace'
    garage.load(ready('Turbo RWD'))
    await garage.saveAndLoad()
    expect(garage.state().problem).toMatch(/wasn’t saved/)
    expect(garage.state()).toMatchObject({ loaded: mine('Drift'), unsaved: true })
    expect(litres(garage)).toBeCloseTo(3, 9)
  })

  test('Resets the Sedan, keeps the gearbox mode and gives that setup’s drive', async () => {
    const garage = await open()
    const session = await createDriveSession()
    garage.connect(session)
    step(session, { ...none, switchMode: true })
    record(session, accelerate, 3)
    garage.load(ready('Turbo RWD'))
    expect([now(session).time, now(session).forwardSpeed, now(session).mode]).toEqual([
      0,
      0,
      'manual',
    ])
    const fresh = await createDriveSession(named('Turbo RWD'))
    step(fresh, { ...none, switchMode: true })
    step(fresh, { ...none, reset: true })
    expect(record(session, accelerate, 3)).toEqual(record(fresh, accelerate, 3))
  })
})

describe('deleting', () => {
  test('asks first', async () => {
    const store = createMemoryStore()
    const garage = await open(store)
    await saveAs(garage, 'Drift')
    garage.askDelete('Drift')
    expect(garage.state().question).toEqual({ kind: 'delete', name: 'Drift' })
    garage.cancel()
    expect(Object.keys(await records(store))).toEqual(['drift'])
    garage.askDelete('Drift')
    await garage.confirm()
    expect(await records(store)).toEqual({})
    expect(garage.state().saved).toEqual([])
  })

  test('a Ready-made setup is not possible, and it can’t be overwritten', async () => {
    const garage = await open()
    garage.askDelete('Stock')
    expect(garage.state().question).toBeUndefined()
    garage.set('displacement', 3)
    garage.save()
    // A name is asked for, and none of theirs is taken.
    expect(garage.state().question).toEqual({ kind: 'name' })
  })

  test('the Saved setup being driven leaves the car, as unsaved changes', async () => {
    const store = createMemoryStore()
    const garage = await open(store)
    tune(garage)
    await saveAs(garage, 'Drift')
    const session = await createDriveSession()
    garage.connect(session)
    record(session, accelerate, 2)
    const before = { values: garage.state().values, time: now(session).time }
    garage.askDelete('Drift')
    await garage.confirm()
    expect({ values: garage.state().values, time: now(session).time }).toEqual(before)
    expect(garage.state()).toMatchObject({ loaded: undefined, unsaved: true })
    // There is nothing to overwrite, so Save asks for a name.
    garage.save()
    expect(garage.state().question).toEqual({ kind: 'name' })
    garage.cancel()
    await garage.stored()
    const again = await open(store)
    expect(again.state()).toMatchObject({ loaded: undefined, unsaved: true })
    expect(again.state().values).toStrictEqual(before.values)
  })
})

describe('coming back', () => {
  /** The same keys from a Reset. */
  const run = (session: DriveSession) => {
    step(session, { ...none, reset: true })
    return [...record(session, accelerate, 8), ...record(session, { ...accelerate, steerLeft: true }, 2)]
  }

  test('gives identical values and an identical drive, unsaved changes included', async () => {
    const store = createMemoryStore()
    const garage = await open(store)
    const session = await createDriveSession()
    garage.connect(session)
    tune(garage)
    await saveAs(garage, 'Drift')
    garage.set('finalDrive', 4.45)
    await garage.stored()

    const again = createGarage(store)
    await again.restore()
    const reloaded = await createDriveSession()
    again.connect(reloaded)
    expect(again.state().values).toStrictEqual(garage.state().values)
    expect(again.setup()).toStrictEqual(garage.setup())
    expect(again.state()).toMatchObject({ loaded: mine('Drift'), unsaved: true, saved: ['Drift'] })
    expect(run(reloaded)).toEqual(run(session))

    // And the Saved setup itself, loaded.
    again.load(mine('Drift'))
    again.loadWithoutSaving()
    garage.load(mine('Drift'))
    garage.loadWithoutSaving()
    expect(again.state().values).toStrictEqual(garage.state().values)
    expect(run(reloaded)).toEqual(run(session))
  })

  test('keeps only tuned values, with a format number', async () => {
    const store = createMemoryStore()
    const garage = await open(store)
    tune(garage)
    await garage.stored()
    expect((await store.read()).current).toStrictEqual({
      format: 1,
      values: { ...garage.state().values },
      loaded: { kind: 'ready-made', name: 'Stock', values: { ...stockValues } },
    })
    expect(Object.keys(garage.state().values)).toEqual(Object.keys(stockValues))
  })

  test('writes the current Setup one at a time and ends with the latest', async () => {
    const memory = createMemoryStore()
    const written: number[] = []
    let running = 0
    let most = 0
    const garage = await open({
      ...memory,
      async writeCurrent(record) {
        most = Math.max(most, ++running)
        await new Promise((done) => setTimeout(done, 5))
        written.push((record as { values: { displacement: number } }).values.displacement)
        await memory.writeCurrent(record)
        running -= 1
      },
    })
    for (const shown of [2.1, 2.2, 2.3, 2.4, 2.5]) garage.set('displacement', shown)
    await garage.stored()
    expect(most).toBe(1)
    // The first at once, and then only the latest.
    expect(written).toEqual([2.1 / 1000, 2.5 / 1000])
  })
})

describe('what is read back', () => {
  const holding = async (saved: Record<string, unknown>, current?: unknown) => {
    const store = createMemoryStore()
    for (const [key, record] of Object.entries(saved)) await store.add(key, record)
    if (current !== undefined) await store.writeCurrent(current)
    return store
  }

  test('a value missing from an older setup becomes the stock one, with a message', async () => {
    const { displacement: _, ...older } = { ...stockValues, boostPressure: 100_000 }
    const garage = await open(await holding({ old: { format: 1, name: 'Old', values: older } }))
    garage.load(mine('Old'))
    expect(garage.state().values).toStrictEqual({ ...stockValues, boostPressure: 100_000 })
    expect(garage.state().notices).toEqual([expect.stringMatching(/no value for.*Displacement/)])
    expect(garage.state().unsaved).toBe(false)
  })

  test('values that aren’t allowed move to the nearest allowed one, with a message', async () => {
    const values = {
      ...stockValues,
      displacement: 9,
      boostPressure: 'lots',
      drivetrain: '6WD',
      // Out of order: 2nd shorter than 1st.
      gear1: 2,
      gear2: 3,
      unknown: 1,
    }
    const garage = await open(await holding({ odd: { format: 1, name: 'Odd', values } }))
    garage.load(mine('Odd'))
    const loaded = garage.state().values
    expect(loaded.displacement * 1000).toBeCloseTo(4, 9)
    expect([loaded.boostPressure, loaded.drivetrain]).toEqual([0, 'RWD'])
    expect([loaded.gear1, loaded.gear2]).toEqual([2, 1.95])
    expect(Object.keys(loaded)).toEqual(Object.keys(stockValues))
    const [notice] = garage.state().notices
    for (const label of ['Displacement', 'Boost', 'Driven wheels', '2nd gear']) {
      expect(notice).toContain(label)
    }
  })

  test('the current Setup is corrected the same way', async () => {
    const current = { format: 1, values: { ...stockValues, displacement: 9 }, loaded: null }
    const garage = await open(await holding({}, current))
    expect(litres(garage)).toBeCloseTo(4, 9)
    expect(garage.state().notices).toEqual([expect.stringContaining('Displacement')])
    expect(garage.state()).toMatchObject({ loaded: undefined, unsaved: true })
  })

  test.each([
    ['not an object', 'junk'],
    ['empty', {}],
    ['without values', { format: 1, name: 'Bad' }],
    ['with none of the values', { format: 1, name: 'Bad', values: { unknown: 1 } }],
    ['without a name', { format: 1, values: stockValues }],
    ['of a newer format', { format: 2, name: 'Bad', values: stockValues }],
  ])('a Saved setup %s is left alone and the others are listed', async (_, bad) => {
    const good = toStored('Good', stockValues)
    const store = await holding({ bad, good })
    const garage = await open(store)
    expect(garage.state().saved).toEqual(['Good'])
    expect(garage.state().notices).toEqual([expect.stringContaining('1 Saved setup can’t be read')])
    // Its name can't take its place either.
    await saveAs(garage, 'Bad')
    expect(garage.state().problem).toMatch(/can’t be read/)
    expect((await records(store)).bad).toEqual(bad)
  })

  test('a newer format number is refused, with that reason', () => {
    const read = readStoredSetup({ format: 2, name: 'New', values: stockValues })
    expect(read).toEqual({ ok: false, reason: expect.stringContaining('newer version') })
  })

  test('a damaged current record gives the Stock setup and is set aside', async () => {
    const store = await holding({ [nameKey('Good')]: toStored('Good', stockValues) }, 'junk')
    const garage = await open(store)
    expect(garage.setup()).toStrictEqual({ ...stockSetup })
    expect(garage.state().saved).toEqual(['Good'])
    expect(garage.state().notices).toEqual([expect.stringContaining('can’t be read')])
    expect(store.aside()).toBe('junk')
  })
})

describe('storage that doesn’t work', () => {
  const checkStillWorks = (garage: Garage) => {
    expect(garage.state()).toMatchObject({ restoring: false, canSave: false })
    expect(garage.state().storageProblem).toMatch(/Setups can’t be kept/)
    garage.set('displacement', 3)
    garage.save()
    expect(garage.state().question).toBeUndefined()
    garage.load(ready('Turbo RWD'))
    garage.loadWithoutSaving()
    expect(garage.setup()).toStrictEqual({ ...named('Turbo RWD') })
  }

  test('refused: the Garage works and says so', async () => {
    const { store, fault } = faulty()
    fault.on = 'read'
    checkStillWorks(await open(store))
  })

  test('never answering: it gives up after 2 seconds', async () => {
    vi.useFakeTimers()
    const { store, fault } = faulty()
    Object.assign(fault, { on: 'read', how: 'hang' })
    const garage = createGarage(store)
    let done = false
    void garage.restore().then(() => (done = true))
    await vi.advanceTimersByTimeAsync(1900)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(200)
    expect(done).toBe(true)
    checkStillWorks(garage)
  })

  test('a later write that fails is reported, until one succeeds', async () => {
    const { store, fault } = faulty()
    const garage = await open(store)
    fault.on = 'writeCurrent'
    garage.set('displacement', 3)
    await garage.stored()
    expect(garage.state().storageProblem).toMatch(/wasn’t stored/)
    fault.on = undefined
    garage.set('displacement', 3.5)
    await garage.stored()
    expect(garage.state().storageProblem).toBeUndefined()
  })

  test.each(['refuse', 'hang'] as const)('a save that the store %ss is not shown as saved', async (how) => {
    const { store, fault } = faulty()
    const garage = await open(store)
    garage.set('displacement', 3)
    Object.assign(fault, { on: 'add', how })
    garage.saveAs()
    vi.useFakeTimers()
    const submitted = garage.submitName('Drift')
    await vi.advanceTimersByTimeAsync(2100)
    await submitted
    expect(garage.state().problem).toMatch(/wasn’t saved/)
    expect(garage.state()).toMatchObject({ saved: [], unsaved: true, loaded: ready('Stock') })
  })

  test('a delete that fails keeps the setup', async () => {
    const { store, fault } = faulty()
    const garage = await open(store)
    await saveAs(garage, 'Drift')
    fault.on = 'remove'
    garage.askDelete('Drift')
    await garage.confirm()
    expect(garage.state().problem).toMatch(/wasn’t deleted/)
    expect(garage.state().saved).toEqual(['Drift'])
  })
})

/** A store whose next read can be held back, with what was in it when it was asked. */
function slow(store: Store = createMemoryStore()) {
  let release: (() => void) | undefined
  let holding = false
  const wrapped: SetupStore = {
    ...store,
    async read() {
      const data = await store.read()
      if (holding) {
        holding = false
        await new Promise<void>((done) => (release = done))
      }
      return data
    },
  }
  return {
    store: wrapped,
    holdNextRead: () => (holding = true),
    release: () => release!(),
  }
}

describe('a slow read of the list', () => {
  test.each(['refresh', 'exportSetups'] as const)(
    'by %s doesn’t undo a save or a delete made while it ran',
    async (read) => {
      const { store, holdNextRead, release } = slow()
      const garage = await open(store)
      await saveAs(garage, 'Old')

      holdNextRead()
      const saving = garage[read]()
      await saveAs(garage, 'New')
      release()
      const text = await saving
      expect(garage.state().saved).toEqual(['New', 'Old'])
      if (read === 'exportSetups') expect(text).toContain('"New"')

      holdNextRead()
      const deleting = garage[read]()
      garage.askDelete('Old')
      await garage.confirm()
      release()
      const after = await deleting
      expect(garage.state().saved).toEqual(['New'])
      if (read === 'exportSetups') expect(after).not.toContain('"Old"')
    },
  )

  test('still brings in what another tab saved, when nothing changed here', async () => {
    const store = createMemoryStore()
    const [garage, other] = [await open(store), await open(store)]
    await saveAs(other, 'Theirs')
    await garage.refresh()
    expect(garage.state().saved).toEqual(['Theirs'])
  })
})
