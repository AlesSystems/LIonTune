import { expect, test } from 'vitest'

const sources = import.meta.glob<string>('../src/simulation/**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
})

test('the simulation imports only Rapier and its own files', () => {
  const forbidden = Object.entries(sources).flatMap(([file, source]) =>
    [...source.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g)]
      .map((match) => match[1]!)
      .filter((name) => name !== '@dimforge/rapier3d-compat')
      .filter((name) => !name.startsWith('.') || /(scene|interface)\//.test(name))
      .map((name) => `${file}: ${name}`),
  )

  expect(Object.keys(sources).length).toBeGreaterThan(0)
  expect(forbidden).toEqual([])
})
