import { describe, expect, test } from 'vitest'
import { createGarage, type Garage } from '../src/garage/garage'
import {
  controls,
  stockSetup,
  stockValues,
  type ControlId,
  type NumberControl,
} from '../src/simulation/driveSession'
import { named } from './driving'
import { rpm } from './handCalculations'

/** Mechanical horsepower, in W. */
const HP = 745.7

const tuned = (changes: Partial<Record<ControlId, number>>) => {
  const garage = createGarage()
  for (const [id, shown] of Object.entries(changes)) garage.set(id as ControlId, shown)
  return garage
}

const numberControl = (id: ControlId) =>
  controls.find((control) => control.id === id) as NumberControl

const shown = (garage: Garage, id: ControlId) =>
  numberControl(id).show(Number(garage.state().values[id]))

/** Each control with the spec's unit, Stock value and limits. */
const SPEC: [ControlId, string, number, number, number][] = [
  ['displacement', 'L', 2, 1, 4],
  ['engineSpeedLimit', 'RPM', 6500, 5000, 9000],
  ['peakTorqueSpeed', 'RPM', 4000, 2500, 5500],
  ['boostPressure', 'bar', 0, 0, 2],
  ['turboLag', 's', 0.5, 0.1, 1.5],
  ['throttleResponse', 's', 0.1, 0.02, 0.6],
  ['powerDelivery', '%', 100, 30, 100],
]

describe('the controls', () => {
  test('are the seven of the engine, turbo and ECU', () => {
    const groups = ['Engine', 'Turbo', 'ECU']
    const theirs = controls.filter((control) => groups.includes(control.group))
    expect(theirs.map((control) => control.id)).toEqual(SPEC.map(([id]) => id))
  })

  test.each(SPEC)('%s is in %s, stock %d, from %d to %d', (id, unit, stock, min, max) => {
    const control = numberControl(id)
    expect([control.unit, control.min, control.max]).toEqual([unit, min, max])
    expect(shown(createGarage(), id)).toBeCloseTo(stock, 9)
    expect(shown(tuned({ [id]: min - 1000 }), id)).toBeCloseTo(min, 9)
    expect(shown(tuned({ [id]: max + 1000 }), id)).toBeCloseTo(max, 9)
    expect(shown(tuned({ [id]: max }), id)).toBeCloseTo(max, 9)
  })

  test.each(SPEC)('%s set back to its stock value is the Stock setup', (id, _unit, stock, min) => {
    const garage = tuned({ [id]: min === stock ? stock + 1 : min })
    expect(garage.setup()).not.toEqual(stockSetup)
    garage.set(id, stock)
    expect(garage.setup()).toStrictEqual({ ...stockSetup })
    expect(garage.state().values).toEqual(stockValues)
  })

  test('a value that is not a number becomes the stock one', () => {
    const garage = tuned({ displacement: 3 })
    garage.set('displacement', NaN)
    expect(shown(garage, 'displacement')).toBe(2)
  })

  test('a typed value is taken with the decimals shown', () => {
    expect(shown(tuned({ boostPressure: 0.777 }), 'boostPressure')).toBeCloseTo(0.78, 9)
  })

  test('Turbo lag is inactive at no boost and keeps its value, as Torque split without AWD', () => {
    const reasons = (garage: Garage) =>
      controls.flatMap((control) => {
        const reason = control.inactive?.(garage.state().values)
        return reason ? [[control.id, reason]] : []
      })
    const garage = tuned({ turboLag: 1 })
    const needsAwd = ['torqueSplit', 'Needs AWD']
    expect(reasons(garage)).toEqual([['turboLag', 'Needs boost'], needsAwd])
    garage.set('boostPressure', 1)
    expect(reasons(garage)).toEqual([needsAwd])
    garage.set('boostPressure', 0)
    expect(shown(garage, 'turboLag')).toBe(1)
  })
})

describe('the Garage model', () => {
  test('typing the values of a Ready-made setup gives exactly that setup', () => {
    const garage = createGarage()
    garage.set('boostPressure', 1)
    expect(garage.state().values.boostPressure).toBe(100_000)
    expect(garage.setup()).toStrictEqual({ ...named('Turbo RWD') })
  })

  test('starts with the Stock setup', () => {
    expect(createGarage().setup()).toStrictEqual({ ...stockSetup })
    expect(createGarage().state().loaded).toEqual({ kind: 'ready-made', name: 'Stock' })
    expect(createGarage().state().unsaved).toBe(false)
  })

  test('takes one control, or several, Back to stock and keeps the rest', () => {
    const garage = tuned({ displacement: 3, engineSpeedLimit: 8000, throttleResponse: 0.3 })
    garage.backToStock(['displacement'])
    expect(shown(garage, 'displacement')).toBe(2)
    expect(shown(garage, 'engineSpeedLimit')).toBeCloseTo(8000, 9)
    garage.backToStock(['engineSpeedLimit', 'peakTorqueSpeed'])
    expect(garage.state().values.engineSpeedLimit).toBe(stockSetup.engineSpeedLimit)
    expect(shown(garage, 'throttleResponse')).toBe(0.3)
  })

  test('tells its listeners of each change, and only of a change', () => {
    const garage = createGarage()
    let told = 0
    const stop = garage.subscribe(() => (told += 1))
    const before = garage.state()
    garage.set('displacement', 2)
    expect([told, garage.state()]).toEqual([0, before])
    expect(garage.state()).toBe(before)
    garage.set('displacement', 3)
    expect(told).toBe(1)
    stop()
    garage.set('displacement', 4)
    expect(told).toBe(1)
  })

  test('shows a loaded Ready-made setup’s values, until one is changed', () => {
    const garage = tuned({ displacement: 3 })
    expect(garage.state().unsaved).toBe(true)
    garage.load({ kind: 'ready-made', name: 'Turbo FWD' })
    garage.loadWithoutSaving()
    expect(shown(garage, 'boostPressure')).toBe(1)
    expect(shown(garage, 'displacement')).toBe(2)
    expect(garage.state().loaded?.name).toBe('Turbo FWD')
    expect(garage.state().unsaved).toBe(false)
    expect(garage.setup()).toStrictEqual({ ...named('Turbo FWD') })
    garage.set('boostPressure', 1.5)
    expect(garage.state().unsaved).toBe(true)
    expect(garage.setup().drivetrain).toBe('FWD')
  })
})

describe('peak power and torque', () => {
  const peaks = (changes: Partial<Record<ControlId, number>> = {}) =>
    tuned(changes).state().peaks

  test('of the Stock setup are 127 hp and 172 N·m', () => {
    // 150.7 N·m at 6,000 RPM.
    expect(peaks().power).toBeCloseTo(150.7 * rpm(6000), 6)
    expect((peaks().power / HP).toFixed(0)).toBe('127')
    expect(peaks().torque).toBeCloseTo(172, 9)
  })

  // The stock curve's RPM axis stretched by the chosen RPM over 4,000, so that the
  // most power moves from 6,000 RPM with it.
  test.each([
    [2500, 3750, 59, 79],
    [4000, 6000, 94.7, 127],
    [5500, 8250, 130, 175],
  ])('with the peak at %d RPM, the most power is at %d: %d kW', (peak, at, kw, hp) => {
    const { power, torque } = peaks({ peakTorqueSpeed: peak, engineSpeedLimit: 9000 })
    expect(power).toBeCloseTo(150.7 * rpm(at), 0)
    expect(Math.abs(power / 1000 - kw)).toBeLessThan(0.5)
    expect(Math.round(power / HP)).toBe(hp)
    expect(torque).toBeCloseTo(172, 9)
  })

  test('count no engine speed above the RPM limit', () => {
    // At 6,500 RPM with the peak at 5,500, between the points at 5,500 and 6,875 RPM.
    const torque = 165 + ((172 - 165) * (6500 - 4125)) / (5500 - 4125)
    expect(torque).toBeGreaterThan(172) // Past the peak: the curve's last rise is behind it.
    const atLimit = 172 + ((166 - 172) * (6500 - 5500)) / (6875 - 5500)
    expect(peaks({ peakTorqueSpeed: 5500 }).power).toBeCloseTo(atLimit * rpm(6500), 0)
  })

  test('rise in proportion to Displacement', () => {
    const big = peaks({ displacement: 3 })
    expect([big.torque / peaks().torque, big.power / peaks().power]).toEqual([
      expect.closeTo(1.5, 9),
      expect.closeTo(1.5, 9),
    ])
  })

  test('double with 1 bar of fully built boost', () => {
    const boosted = peaks({ boostPressure: 1 })
    expect(boosted.torque).toBeCloseTo(344, 9)
    expect(boosted.power).toBeCloseTo(2 * peaks().power, 6)
  })

  test('are unchanged by the ECU and by Turbo lag without boost', () => {
    expect(peaks({ throttleResponse: 0.6, powerDelivery: 30, turboLag: 1.5 })).toEqual(peaks())
  })
})
