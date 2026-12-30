/** A number as a player types it. */

/**
 * Digits in groups of three, apart by one kind of space, comma or point, and
 * perhaps decimals after the other decimal sign.
 */
const GROUPED = /^([+-]?\d{1,3}(?:(\s|[,.])\d{3})(?:\2\d{3})*)(?:(?!\2)[,.](\d*))?$/

/**
 * The number typed into a field whose value is shown with this many decimals, or
 * nothing if it isn't one. A comma is a decimal sign, as is a point. Where no
 * decimals are shown, a comma, point or space followed by three digits separates
 * thousands instead: “7,500” is 7500 RPM, not 7.5.
 */
export function typedNumber(typed: string, decimals: number): number | undefined {
  const text = typed.trim()
  if (!text) return
  const grouped = decimals === 0 ? GROUPED.exec(text) : null
  const plain = grouped
    ? `${grouped[1]!.replace(/[\s,.]/g, '')}.${grouped[3] ?? ''}`
    : text.replace(',', '.')
  const value = Number(plain)
  return Number.isFinite(value) ? value : undefined
}
