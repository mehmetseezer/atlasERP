import { describe, expect, it } from 'vitest'
import { readDate, readDays, readGender, readPeopleTable, readWorkType } from '../../application/people-table.ts'
import { DEFAULT_NOTICE_RULES, absenceDue, entryDue, exitDue, noticeWeeks, seniorityOf } from '../../domain/sgk.ts'

describe('SGK bildirim süreleri', () => {
  it('giriş bir gün önce, aynı gün sayılan işyerinde o gün; çıkış on gün içinde', () => {
    expect(entryDue('2026-03-01', false)).toBe('2026-02-28')
    expect(entryDue('2026-03-01', true)).toBe('2026-03-01')
    expect(exitDue('2026-02-25')).toBe('2026-03-07')
  })
  it('rapor bildirimi, raporun bittiği ayı izleyen ayın 26\'sına kadardır', () => {
    expect(absenceDue('2026-02-02')).toBe('2026-03-26')
    expect(absenceDue('2026-12-31')).toBe('2027-01-26')
  })
})

describe('ihbar süresi ve kıdem', () => {
  it.each([
    ['2026-06-30', 2],
    ['2026-07-01', 4],
    ['2027-07-01', 4],
    ['2027-07-02', 6],
    ['2029-01-01', 6],
    ['2029-01-02', 8],
  ])('1 Ocak 2026\'da başlayana %s günü %i hafta', (on, weeks) => expect(noticeWeeks(DEFAULT_NOTICE_RULES, '2026-01-01', on)).toBe(weeks))
  it('kıdem yıl, ay ve gün olarak bulunur; son gün dahildir', () => {
    expect(seniorityOf('2024-01-15', '2026-04-14')).toEqual({ years: 2, months: 3, days: 0 })
    expect(seniorityOf('2024-01-15', '2024-01-15')).toEqual({ years: 0, months: 0, days: 1 })
  })
})

describe('personel listesi', () => {
  it('başlıklar Türkçe yazım farklarıyla tanınır, son kelime soyaddır', () => {
    const t = readPeopleTable('ADI SOYADI\tT.C. Kimlik No\tDoğum Tarihi\tİşe Giriş Tarihi\tBölüm\tGörevi\tKalan Yıllık İzin\nAyşe Nur Çelik\t1\t1.2.1990\t03/04/2020\tÜretim\tOperatör\t12,5\n\t\t\t\t\t\t')
    expect(t.missing).toEqual([])
    expect(t.rows).toHaveLength(1)
    expect(t.rows[0]!.cells).toMatchObject({ first: 'Ayşe Nur', last: 'Çelik', birth: '1.2.1990', department: 'Üretim', position: 'Operatör', leave: '12,5' })
  })
  it('zorunlu sütun eksikse adı döner; boş tablo ayrı bildirilir', () => {
    expect(readPeopleTable('Ad soyad\tDepartman\nA B\tX').missing).toEqual(['birth', 'start', 'position'])
    expect(readPeopleTable('  ').missing).toEqual(['empty'])
  })
  it('tarih, gün ve seçenekler okunur; tanınmayan değer ayrılır', () => {
    expect([readDate('1.2.2020'), readDate('2020-02-01 00:00'), readDate('31.02.2020'), readDate('')]).toEqual(['2020-02-01', '2020-02-01', undefined, undefined])
    expect([readDays('12,5 gün'), readDays('-3'), readDays('on iki')]).toEqual(['12.5', '-3', undefined])
    expect([readGender('Kadın'), readGender(''), readGender('belirsiz'), readWorkType('Yarı zamanlı')]).toEqual(['female', undefined, null, 'part'])
  })
})
