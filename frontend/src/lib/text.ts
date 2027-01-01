/** "1 night", "3 nights". Only for nouns that take a plain "s". */
export const count = (n: number, noun: string): string => `${n.toLocaleString('en-US')} ${noun}${n === 1 ? '' : 's'}`
