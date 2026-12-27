/** Gösterim biçimleri (ADR-0065): kullanıcı tercihi, dile göre varsayılan ve saklanan değerin çevrilmesi. */
import { afterEach, describe, expect, it } from 'vitest'
import { DATE_FORMATS, amountText, dateText, dateTimeText, decimalText, installPreferences, numberLocale, pageSize, type DateFormat } from '../src/index.ts'

afterEach(() => installPreferences(undefined))

describe('gösterim biçimi', () => {
  it('tercih yoksa Türkçenin biçimi kullanılır', () => {
    expect([dateText('2026-12-31'), decimalText('12.50'), (1234.5).toLocaleString(numberLocale()), pageSize()]).toEqual(['31.12.2026', '12,50', '1.234,5', 50])
  })
  it('tutar metni yuvarlanmadan biçimlenir; sayı olmayan metin değişmez', () => {
    expect([amountText('-1234567890123456.5'), amountText('12.5000', { max: 4 }), amountText('12.3456', { max: 4 }), amountText('1500', { min: 0 }), amountText('yok')]).toEqual(['−1.234.567.890.123.456,50', '12,50', '12,3456', '1.500', 'yok'])
    expect([amountText('1234.5', { format: 'point' }), amountText('1234.5', { format: 'space' })]).toEqual(['1,234.50', (1234.5).toLocaleString('fr-FR', { minimumFractionDigits: 2 })])
  })
  it('seçilen biçim her çağrıda okunur', () => {
    installPreferences(() => ({ numberFormat: 'point', dateFormat: 'mdy/', pageSize: 15 }))
    expect([dateText('2026-12-31'), decimalText('12.50'), (1234.5).toLocaleString(numberLocale()), pageSize()]).toEqual(['12/31/2026', '12.50', '1,234.5', 15])
  })
  it('her tarih biçimi günü, ayı ve yılı aynı sırayla yazar', () => {
    const all = (iso: string) => (Object.keys(DATE_FORMATS) as DateFormat[]).map((f) => dateText(iso, f))
    expect(all('2026-12-31')).toEqual(['31.12.2026', '31/12/2026', '12/31/2026', '2026-12-31'])
    expect(all('2026-12')).toEqual(['12.2026', '12/2026', '12/2026', '2026-12'])
    expect([dateText('2026'), dateText(null), dateText('bilinmiyor')]).toEqual(['2026', '', 'bilinmiyor'])
  })
  it('an, yerel güne çevrilir', () => {
    expect(dateTimeText('2026-12-31T22:05:00Z')).toBe('01.01.2027 01:05')
    expect(dateTimeText(new Date('2026-12-31T22:05:00Z'), { timeZone: 'UTC', time: false })).toBe('31.12.2026')
    expect(dateTimeText(null)).toBe('')
  })
})
