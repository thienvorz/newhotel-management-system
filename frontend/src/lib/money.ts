/** The backend stores no currency; the app shows US dollars. */
const whole = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const exact = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export const formatMoney = (amount: number): string => (Number.isInteger(amount) ? whole : exact).format(amount)

/** Counted in cents: 0.1 * 3 is not 0.3 in floating point, and the backend compares totals exactly. */
export const stayTotal = (pricePerNight: number, nights: number): number => (Math.round(pricePerNight * 100) * nights) / 100

/** A point is worth exactly one cent, as in Points.java. */
export const pointsValue = (points: number): number => points / 100

/** What is left to pay. In cents for the same reason as above. The server works it out again and charges its own result. */
export const afterPoints = (total: number, points: number): number => (Math.round(total * 100) - points) / 100

/** The most points a customer can use for a stay: no more than they have, nor than the allowed part of the price. */
export const maxPoints = (total: number, balance: number, maxPercent: number): number =>
  Math.min(balance, Math.floor((Math.round(total * 100) * maxPercent) / 100))
