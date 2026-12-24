import { describe, expect, it } from 'vitest'
import { draftNumber, issueNumber, localDate } from '../src/index.ts'

describe('belge tarihi ve numarası', () => {
  it('gece 00.00 ile 03.00 arasında Türkiye günü kullanılır', () => {
    expect(localDate(new Date('2026-12-23T20:59:00Z'))).toBe('2026-12-23')
    expect(localDate(new Date('2026-12-23T21:30:00Z'))).toBe('2026-12-24')
    expect(localDate(new Date('2026-12-31T22:00:00Z'))).toBe('2027-01-01')
  })

  it('taslak numara almaz; numara bir kez verilir', async () => {
    const draft = draftNumber('01JABCDEFGHJKMNPQRSTVWXYZ0')
    expect(draft).toBe('Taslak VWXYZ0')
    expect(await issueNumber(draft, async () => 'SS-2026-00001')).toBe('SS-2026-00001')
    expect(await issueNumber('SS-2026-00001', async () => 'SS-2026-00002')).toBe('SS-2026-00001')
  })
})
