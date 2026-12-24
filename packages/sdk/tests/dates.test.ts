import { describe, expect, it } from 'vitest'
import { monthGrid, shiftMonth } from '../src/dates.ts'

describe('takvim günleri', () => {
  it('ay kaydırma yıl sınırını geçer', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
  })

  it('pazartesiden başlayan tam haftalar döner', () => {
    const december = monthGrid('2026-12')
    expect([december[0], december.at(-1), december.length]).toEqual(['2026-11-30', '2027-01-03', 35])
    // Pazartesi başlayıp pazar biten ay: ek gün yok.
    expect(monthGrid('2027-02')).toHaveLength(28)
    expect(monthGrid('2026-08').length % 7).toBe(0)
  })
})
