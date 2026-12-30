import { expect, test } from 'vitest'
import { typedNumber } from '../src/interface/typedNumber'

test.each<[string, number]>([
  ['7500', 7500],
  ['7,500', 7500],
  ['7.500', 7500],
  ['1 800', 1800],
  // The spaces that other programs put between thousands.
  ['1\u00a0800', 1800],
  ['1\u202f800', 1800],
  [' 1,800 ', 1800],
  ['1,800.4', 1800.4],
  ['1.800,4', 1800.4],
  ['1,000,000', 1_000_000],
  ['-1,800', -1800],
  // Not three digits, so a decimal sign.
  ['7,5', 7.5],
  ['7.50', 7.5],
  ['7500.5', 7500.5],
  ['7,5000', 7.5],
  ['7500,000', 7500],
])('without decimals, %j is %d', (typed, value) => {
  expect(typedNumber(typed, 0)).toBe(value)
})

test.each<[string, number]>([
  ['0,8', 0.8],
  ['0.8', 0.8],
  ['1,500', 1.5],
  ['1.500', 1.5],
  [',5', 0.5],
  ['2', 2],
])('with decimals, %j is %d', (typed, value) => {
  expect(typedNumber(typed, 2)).toBe(value)
})

test.each(['', '   ', 'abc', '7,500 RPM', '1,800,5', '7,500,', '1 80', '1  800', '1,800 000', ',', 'Infinity', 'NaN'])(
  '%j is not a number',
  (typed) => {
    expect(typedNumber(typed, 0)).toBeUndefined()
  },
)

test('thousands are not read where decimals are shown', () => {
  expect(typedNumber('1 800', 2)).toBeUndefined()
  expect(typedNumber('1,800.5', 2)).toBeUndefined()
})
