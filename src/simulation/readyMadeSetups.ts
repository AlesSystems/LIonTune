/** The fixed setups picked in the Developer panel to compare drives before the garage exists. */
import { stockSetup, type Setup } from './setup'

export interface ReadyMadeSetup {
  name: string
  setup: Readonly<Setup>
}

const readyMade = (name: string, changes: Partial<Setup>): ReadyMadeSetup =>
  Object.freeze({ name, setup: Object.freeze({ ...stockSetup, ...changes }) })

/** Stock first: a drive starts with it. */
export const readyMadeSetups: readonly ReadyMadeSetup[] = Object.freeze([
  readyMade('Stock', {}),
  readyMade('Turbo RWD', { boostPressure: 100_000, turboLag: 0.5 }),
])
