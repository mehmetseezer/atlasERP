import { describe, expect, it } from 'vitest'
import { bucketOf, daysBetween } from '../../domain/aging.ts'

describe('Yaşlandırma dilimleri', () => {
  it('vadesi bugün olan gecikmemiştir; sınırlar 30, 60 ve 90. gündedir', () => {
    const asOf = '2026-12-31'
    const cases: Array<[string, string]> = [
      ['2027-01-15', 'notDue'],
      ['2026-12-31', 'notDue'],
      ['2026-12-30', 'd30'],
      ['2026-12-01', 'd30'],
      ['2026-11-30', 'd60'],
      ['2026-11-01', 'd60'],
      ['2026-10-31', 'd90'],
      ['2026-10-02', 'd90'],
      ['2026-10-01', 'over90'],
    ]
    for (const [due, bucket] of cases) expect(bucketOf(due, asOf), due).toBe(bucket)
  })
  it('gün farkı yıl ve şubat geçişinde doğrudur', () => {
    expect(daysBetween('2027-12-31', '2028-03-01')).toBe(61)
    expect(daysBetween('2026-03-01', '2026-02-28')).toBe(-1)
  })
})
