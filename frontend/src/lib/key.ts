/** A new Idempotency-Key. Not crypto.randomUUID(), which is missing when the site is opened over plain HTTP. */
export const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('')
