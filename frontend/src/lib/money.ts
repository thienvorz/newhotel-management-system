/** The backend stores no currency; the app shows US dollars. */
const whole = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const exact = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export const formatMoney = (amount: number): string => (Number.isInteger(amount) ? whole : exact).format(amount)

/** Counted in cents: 0.1 * 3 is not 0.3 in floating point, and the backend compares totals exactly. */
export const stayTotal = (pricePerNight: number, nights: number): number => (Math.round(pricePerNight * 100) * nights) / 100
