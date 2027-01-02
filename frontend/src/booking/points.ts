/** What was typed as a whole number of points, 0 for nothing, or null if it can't be used. "1,000" and "1 000" are fine. */
export function parsePoints(typed: string, most: number): number | null {
  const digits = typed.replace(/[\s,]/g, '')
  if (!/^\d{0,12}$/.test(digits)) return null
  const points = Number(digits)
  return points <= most ? points : null
}
