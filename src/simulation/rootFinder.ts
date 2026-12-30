/** Where a rising function crosses zero. The clutch and the differential share it. */

/**
 * The x between lo and hi at which f, which never falls, reaches zero. If it
 * can't within them, the bound nearest to it. The search starts at the guess,
 * and ends once f is within the tolerance. f may jump.
 */
export function findRoot(
  f: (x: number) => number,
  guess: number,
  lo: number,
  hi: number,
  tolerance: number,
) {
  const start = Math.min(hi, Math.max(lo, guess))
  const atStart = f(start)
  if (Math.abs(atStart) <= tolerance) return start
  const bound = atStart < 0 ? hi : lo
  if (start === bound) return bound
  const atBound = f(bound)
  if (atStart < 0 ? atBound <= 0 : atBound >= 0) return bound

  let [a, atA, b, atB] =
    atStart < 0 ? [start, atStart, bound, atBound] : [bound, atBound, start, atStart]
  /** Which end moved last, for the Illinois correction. */
  let moved = 0
  let middle = start
  for (let i = 0; i < 60; i++) {
    // False position, then plain halving if it has not settled by then.
    middle = i < 20 ? (a * atB - b * atA) / (atB - atA) : (a + b) / 2
    const value = f(middle)
    // Where f jumps across zero, only the bracket can close.
    if (Math.abs(value) <= tolerance || b - a <= 1e-9) break
    if (value < 0) {
      a = middle
      atA = value
      if (moved < 0) atB /= 2
      moved = -1
    } else {
      b = middle
      atB = value
      if (moved > 0) atA /= 2
      moved = 1
    }
  }
  return middle
}

/** How many secant steps to try before falling back on the bracket. */
const SECANT_STEPS = 6

/**
 * findRoot for a crossing that is looked for again and again, close to where it
 * was, in a smooth enough f. It first takes secant steps from the guess, starting
 * with the slope the last search ended on, which costs far fewer calls than
 * closing a bracket. slope is where the first search starts from.
 */
export function createNearSearch(slope: number, tolerance: number) {
  function find(f: (x: number) => number, guess: number, lo: number, hi: number) {
    let x = Math.min(hi, Math.max(lo, guess))
    let value = f(x)
    let steepness = slope
    for (let i = 0; i < SECANT_STEPS && Math.abs(value) > tolerance; i++) {
      const next = x - value / steepness
      if (!(next >= lo && next <= hi) || next === x) break
      const nextValue = f(next)
      steepness = (nextValue - value) / (next - x)
      x = next
      value = nextValue
      // Flat or falling: only a bracket can find the way.
      if (!(steepness > 0)) break
    }
    if (steepness > 0) slope = steepness
    return Math.abs(value) <= tolerance ? x : findRoot(f, x, lo, hi, tolerance)
  }

  return { find, slope: () => slope }
}
