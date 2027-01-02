import { describe, expect, it } from 'vitest'
import { parseCriteria, toParams, type Criteria } from './criteria.ts'

const NOW = new Date('2027-01-01T05:00:00Z')
const parse = (query: string) => parseCriteria(new URLSearchParams(query), NOW)

describe('search address', () => {
  it('survives a round trip', () => {
    const all: Criteria = {
      city: 'Đà Nẵng', checkIn: '2027-02-01', checkOut: '2027-02-04', guests: 3, minPrice: 0, maxPrice: 99.5,
      starRating: 4, minGuestRating: 4.5, amenityIds: [1, 6], roomType: 'SUITE', sort: 'price,asc', page: 2,
    }
    expect(parse(toParams(all).toString())).toEqual(all)
  })

  it('leaves out defaults', () => {
    expect(toParams(parse('')).toString()).toBe('')
  })

  it.each([
    ['dates in the past', 'checkIn=2026-12-01&checkOut=2026-12-03'],
    ['only one date', 'checkIn=2027-02-01'],
    ['dates the wrong way round', 'checkIn=2027-02-03&checkOut=2027-02-01'],
    ['too many nights', 'checkIn=2027-02-01&checkOut=2027-04-01'],
    ['a day that does not exist', 'checkIn=2027-02-30&checkOut=2027-03-02'],
    ['nonsense numbers', 'guests=abc&minPrice=-5&stars=9&rating=4.2&page=0&maxPrice=Infinity'],
    ['unknown names', 'type=CASTLE&sort=name,asc&amenities=99,x&type=toString'],
    ['a blank city', 'city=%20%20'],
  ])('ignores %s', (_, query) => {
    expect(parse(query)).toEqual({ sort: 'starRating,desc', page: 0 })
  })

  it('treats the same amenities in another order as the same search', () => {
    expect(parse('amenities=6,1,6')).toEqual(parse('amenities=1,6'))
  })
})
