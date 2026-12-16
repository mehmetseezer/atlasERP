import { describe, expect, it } from 'vitest'
import { formatDisplayDate } from '../http/shell.ts'

describe('formatDisplayDate', () => {
  it('UTC değeri İstanbul saatiyle gösterir', () => {
    expect(formatDisplayDate('2026-12-16T19:04:01.199Z', true)).toBe('16.12.2026 22:04')
    expect(formatDisplayDate(new Date('2026-12-16T22:30:00Z'), false)).toBe('17.12.2026')
  })

  it('boş ve geçersiz değerleri bozmadan döndürür', () => {
    expect(formatDisplayDate(null, true)).toBe('')
    expect(formatDisplayDate('', false)).toBe('')
    expect(formatDisplayDate('tarih değil', true)).toBe('tarih değil')
  })
})
