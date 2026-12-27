/** Tarayıcı kodu kullanıcının biçimini izler (ADR-0065): tablo sıralaması, grafik ve takvim. */
import { afterEach, describe, expect, it } from 'vitest'
// @ts-expect-error tarayıcı betiği; tip tanımı yok
import { dateText, leadingDate, useFormat } from '../js/lib/format.js'
// @ts-expect-error tarayıcı betiği; tip tanımı yok
import { parseCell } from '../js/lib/cell_value.js'
// @ts-expect-error tarayıcı betiği; tip tanımı yok
import { chartModel, formatValue, tableSpec } from '../js/lib/chart_model.js'
// @ts-expect-error tarayıcı betiği; tip tanımı yok
import { parseTyped } from '../js/components/date_picker.js'

afterEach(() => useFormat())

describe('kullanıcının biçimi', () => {
  it('hücredeki sayı ve tarih seçilen düzende okunur', () => {
    useFormat({ number: 'en-GB', date: 'mdy/' })
    expect([parseCell('12,910.80 TRY'), parseCell('1.250'), parseCell('12/24/2026 09:30')]).toEqual([
      { kind: 'number', value: 12910.8 },
      { kind: 'number', value: 1.25 },
      { kind: 'date', value: 202612240930 },
    ])
    useFormat({ number: 'fr-FR', date: 'ymd-' })
    expect([parseCell(`${(12910.8).toLocaleString('fr-FR')} TRY`), parseCell('2026-12-24')]).toEqual([
      { kind: 'number', value: 12910.8 },
      { kind: 'date', value: 202612240000 },
    ])
  })
  it('tarih her düzende gidip gelir; başka düzendeki metin tarih sayılmaz', () => {
    for (const date of ['dmy.', 'dmy/', 'mdy/', 'ymd-']) {
      useFormat({ date })
      expect(leadingDate(dateText('2026-12-31')), date).toBe('2026-12-31')
    }
    useFormat({ date: 'ymd-' })
    expect(leadingDate('31.12.2026')).toBe('')
  })
  it('grafik günleri eskiden yeniye dizer ve etiketi seçilen düzende yazar', () => {
    useFormat({ number: 'en-GB', date: 'mdy/' })
    const columns = [
      { label: 'Tarih', kind: 'date', texts: ['01/05/2027', '12/31/2026'], hrefs: [] },
      { label: 'Tutar', kind: 'number', texts: ['1,000.50', '20.00'] },
    ]
    const spec = tableSpec(columns, { label: 'Tarih', values: ['Tutar'] })
    expect(spec.items.map((i: { label: string; value: number }) => [i.label, i.value])).toEqual([['12/31/2026', 20], ['01/05/2027', 1000.5]])
    expect(formatValue(1234.5, chartModel({ ...spec, unit: 'TRY' }))).toBe('1,234.50 TRY')
  })
  it('elle yazılan tarihte ay ya da gün önce okunur', () => {
    const now = new Date(2026, 5, 1)
    expect(parseTyped('03/04/2026', now)).toBe('2026-04-03')
    useFormat({ date: 'mdy/' })
    expect([parseTyped('03/04/2026', now), parseTyped('0304', now), parseTyped('15', now), parseTyped('2026-04-03', now)]).toEqual(['2026-03-04', '2026-03-04', '2026-06-15', '2026-04-03'])
  })
})
