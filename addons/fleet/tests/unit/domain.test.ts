/** Filo hesapları: km zinciri, tüketim, yasal süreler, ekstre ve kira. */
import { describe, expect, it } from 'vitest'
import { current, defaultValidTo, dueReminder, mtvInstallment, parseReminderDays } from '../../domain/compliance.ts'
import { average, deviation, intervals, isAbnormal, perKm, type Fill } from '../../domain/consumption.ts'
import { netOf, rentBetween } from '../../domain/costs.ts'
import { chain, type Reading } from '../../domain/odometer.ts'
import { normalizePlate } from '../../domain/plate.ts'
import { readDate, readDecimal, readStatement } from '../../domain/statement.ts'

const reading = (id: string, readOn: string, value: number, replaced = false): Reading => ({ id, readOn, value, replaced, createdAt: id })
const fill = (id: string, date: string, liters: string, totalKm: number | null, full = true): Fill => ({ id, date, liters, full, totalKm })

describe('km zinciri', () => {
  it('geriye dönük kayıt tarihine göre denetlenir; gösterge değişince toplam km sürer', () => {
    const ok = chain([reading('b', '2026-03-01', 2000), reading('a', '2026-01-01', 1000), reading('c', '2026-04-01', 50, true)])
    expect(ok).toMatchObject({ ok: true, last: { id: 'c' } })
    expect(ok.ok && [...ok.totals]).toEqual([['a', 1000], ['b', 2000], ['c', 2050]])
    expect(chain([reading('a', '2026-01-01', 1000), reading('b', '2026-03-01', 2000), reading('c', '2026-02-01', 2500)])).toMatchObject({ ok: false, message: expect.stringMatching(/01\.03\.2026 okuması \(2000 km\)/) })
  })
})

describe('tüketim', () => {
  it('600 km ve 42 litre 7,00 eder; kısmi dolum yakıta eklenir, km\'siz dolum aralık kapatmaz', () => {
    expect(average(intervals([fill('a', '2026-01-01', '40', 1000), fill('b', '2026-01-10', '42', 1600)]))).toBe('7.00')
    const list = intervals([fill('a', '2026-01-01', '40', 1000), fill('b', '2026-01-05', '20', 1300, false), fill('c', '2026-01-07', '2.5', null), fill('d', '2026-01-10', '19.5', 1600)])
    expect(list).toHaveLength(1)
    expect(average(list)).toBe('7.00')
    expect(average([])).toBeNull()
  })
  it('sapma ve km başı tutar', () => {
    expect(deviation('8.40', '7.00')).toBe(20)
    expect([isAbnormal('8.40', '7.00', 20), isAbnormal('8.41', '7.00', 20), isAbnormal('9', null, 20)]).toEqual([false, true, false])
    expect([perKm('1500.00', 600), perKm('10', 0)]).toEqual(['2.50', null])
  })
})

describe('yasal takip', () => {
  it('hususi otomobilde ilk muayene 3, sonraki 2 yıl; ticaride 1 yıl; MTV hesaplanmaz', () => {
    const car = { usage: 'private', body: 'car', registeredOn: '2026-02-10' }
    expect(defaultValidTo('inspection', '2026-02-10', car)).toBe('2029-02-10')
    expect(defaultValidTo('inspection', '2029-02-10', car)).toBe('2031-02-10')
    expect(defaultValidTo('emission', '2026-02-10', { ...car, usage: 'commercial' })).toBe('2027-02-10')
    expect(defaultValidTo('inspection', '2026-02-10', { ...car, body: 'van' })).toBe('2027-02-10')
    expect(defaultValidTo('casco', '2028-02-29', car)).toBe('2029-02-28')
    expect(defaultValidTo('mtv', '2026-01-01', car)).toBeNull()
  })
  it('her eşik bir kez gider; kaçan eşik ertesi gün yakalanır', () => {
    const days = parseReminderDays('30, 15,1')!
    expect(days).toEqual([30, 15, 1])
    expect(parseReminderDays('30;15')).toBeUndefined()
    const due = (today: string, last: number | null) => dueReminder('2026-03-31', today, days, last)
    expect([due('2026-02-28', null), due('2026-03-01', null), due('2026-03-02', 30), due('2026-03-17', 30), due('2026-03-30', 15), due('2026-03-31', 1), due('2026-04-01', null)]).toEqual([undefined, 30, undefined, 15, 1, undefined, undefined])
  })
  it('yenilenen kayıt ve ödenen taksit takipten düşer', () => {
    const item = (id: string, type: string, validTo: string, paidOn: string | null = null) => ({ id, vehicleId: 'v', type, validTo, paidOn })
    expect(current([item('eski', 'casco', '2026-01-01'), item('yeni', 'casco', '2027-01-01'), item('ödendi', 'mtv', '2026-01-31', '2026-01-20'), item('açık', 'mtv', '2026-07-31')]).map((x) => x.id)).toEqual(['açık', 'yeni'])
    expect(mtvInstallment('2026-07-04')).toMatchObject({ from: '2026-07-01', due: '2026-07-31' })
    expect(mtvInstallment('2026-03-04')).toBeUndefined()
  })
})

describe('yakıt ekstresi', () => {
  it('Türkçe tarih, tutar ve plaka okunur; belirsiz sayı reddedilir', () => {
    expect([readDate('5.1.2026 14:30'), readDate('31/12/2026'), readDate('31.02.2026')]).toEqual(['2026-01-05', '2026-12-31', undefined])
    expect([readDecimal('1.234,56'), readDecimal('1234.56'), readDecimal('42,5 '), readDecimal('1.234')]).toEqual(['1234.56', '1234.56', '42.5', undefined])
    expect(normalizePlate(' 34 abc-123')).toBe('34ABC123')
  })
  it('sütunlar adından tanınır; eksik sütun ve bozuk satır yerini söyler', () => {
    const { lines, issues } = readStatement([['İşlem Tarihi', 'PLAKA', 'Litre', 'Tutar (TL)', 'KM'], ['05.01.2026', '34 AB 1', '40,00', '1.800,00', '0'], ['dün', '34 AB 1', '0', '10', '5']], false)
    expect(lines).toEqual([expect.objectContaining({ plate: '34 AB 1', fueledOn: '2026-01-05', liters: '40.00', amount: '1800.00' })])
    expect(lines[0]).not.toHaveProperty('odometer')
    expect(issues.map((i) => [i.row, i.field])).toEqual([[3, 'Tarih'], [3, 'Miktar']])
    expect(readStatement([['Plaka', 'Tarih']], false).issues.map((i) => i.field)).toEqual(['Miktar', 'Tutar'])
  })
})

it('kira gün oranında, matrah KDV dahil tutardan', () => {
  const rental = { monthlyRent: '30000', start: '2026-01-16', end: null }
  expect(rentBetween(rental, '2026-01-01', '2026-02-28').toDecimalString()).toBe('45483.87')
  expect(rentBetween({ ...rental, end: '2026-01-10' }, '2026-02-01', '2026-02-28').isZero()).toBe(true)
  expect(netOf('1200', 20)).toBe('1000.00')
})
