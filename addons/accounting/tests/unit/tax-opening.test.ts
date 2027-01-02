/** Vergi takvimi, geçici vergi ön hesabı ve açılış mizanı okuyucusu (ADR-0082) */
import { describe, expect, it } from 'vitest'
import { local } from '../../domain/ledger.ts'
import { readNumber, readOpeningTable } from '../../application/opening-table.ts'
import { provisionalTax } from '../../domain/provisional-tax.ts'
import { dueOn, parseTaxFilingId, taxSlots, taxState } from '../../domain/tax-calendar.ts'

const corporate = { taxpayer: 'corporate', withholding: 'monthly', eLedger: 'monthly' } as const
const due = (slots: ReturnType<typeof taxSlots>, kind: string, period: string) => slots.find((s) => s.kind === kind && s.period === period)?.due

describe('vergi takvimi', () => {
  it('kurumlar mükellefinin beyanname günleri', () => {
    const slots = taxSlots(corporate, 2026)
    expect(due(slots, 'vat1', '2026-12')).toBe('2027-01-28')
    expect(due(slots, 'vat2', '2026-01')).toBe('2026-02-25')
    expect(due(slots, 'withholding', '2026-03')).toBe('2026-04-26')
    expect(['Q1', 'Q2', 'Q3', 'Q4'].map((q) => due(slots, 'provisional', `2026-${q}`))).toEqual(['2026-05-17', '2026-08-17', '2026-11-17', '2027-02-17'])
    expect(due(slots, 'annual', '2026')).toBe('2027-04-30')
    expect(due(slots, 'e_ledger', '2026-01')).toBe('2026-05-14')
    expect(due(slots, 'e_ledger', '2026-12')).toBe('2027-05-14')
  })
  it('şahıs işletmesinde üç aylık muhtasar, mart beyannamesi ve üç aylık berat', () => {
    const slots = taxSlots({ taxpayer: 'income', withholding: 'quarterly', eLedger: 'quarterly' }, 2026)
    expect(slots.filter((s) => s.kind === 'withholding').map((s) => s.due)).toEqual(['2026-04-26', '2026-07-26', '2026-10-26', '2027-01-26'])
    expect(due(slots, 'annual', '2026')).toBe('2027-03-31')
    expect(slots.filter((s) => s.kind === 'e_ledger').map((s) => s.due)).toEqual(['2026-06-10', '2026-09-10', '2026-12-10', '2027-04-10'])
  })
  it('hafta sonu, resmi tatil ve bayram izleyen iş gününe kayar', () => {
    expect(dueOn('2026-04-26')).toBe('2026-04-27') // pazar
    expect(dueOn('2027-01-28')).toBe('2027-01-28')
    expect(dueOn('2026-08-29')).toBe('2026-08-31') // cumartesi, ardından 30 Ağustos
    expect(dueOn('2026-05-26', new Map([['2026-05-26', 0], ['2026-05-27', 0], ['2026-05-28', 0], ['2026-05-29', 0]]))).toBe('2026-06-01')
  })
  it('durum: dönem sürerken beklemez, boş ay verilmez', () => {
    const slot = { filedOn: '', to: '2026-01-31', due: '2026-02-25', empty: false }
    expect(taxState(slot, '2026-01-31')).toBe('upcoming')
    expect(taxState(slot, '2026-02-25')).toBe('due')
    expect(taxState(slot, '2026-02-26')).toBe('late')
    expect(taxState({ ...slot, empty: true }, '2026-02-26')).toBe('none')
    expect(taxState({ ...slot, filedOn: '2026-02-20' }, '2026-03-26')).toBe('filed')
  })
  it('kimlik türü ve dönemi taşır', () => {
    expect(parseTaxFilingId('provisional-2026-Q4')).toEqual({ kind: 'provisional', period: '2026-Q4', year: 2026 })
    expect(parseTaxFilingId('vat1-2026-13')).toBeUndefined()
    expect(parseTaxFilingId('x-2026')).toBeUndefined()
  })
  it('geçici vergi kümülatiftir; önceki dönemin vergisi düşülür, eksiye inmez', () => {
    const inputs = { additions: local('1000'), deductions: local('500'), losses: local('2000'), credits: local('100') }
    const r = provisionalTax(local('11500'), inputs, '25', local('900'))
    expect([r.base, r.tax, r.payable].map((m) => m.toDecimalString())).toEqual(['10000.00', '2500.00', '1500.00'])
    expect(provisionalTax(local('-5000'), inputs, '25', local('0')).payable.isZero()).toBe(true)
  })
})

describe('açılış mizanı', () => {
  it('Türkçe ve İngilizce sayı biçimleri', () => {
    expect(['1.234,56', '1,234.56', '1234.5', '1.234', '1.234.567', '(1.250,00)', '', '-', '0,5', '12,345.00', '₺ 10'].map(readNumber)).toEqual(['1234.56', '1234.56', '1234.50', '1234.00', '1234567.00', '-1250.00', '0', '0', '0.50', '12345.00', '10.00'])
    expect(readNumber('1,2345')).toBeUndefined()
    expect(readNumber('abc')).toBeUndefined()
  })
  it('üst hesap, toplam ve sıfır bakiye atlanır; bakiye sütunu toplam sütunundan önce gelir', () => {
    const text = [
      'Örnek Ticaret A.Ş. 2026 mizanı',
      'Hesap Kodu\tHesap Adı\tBorç\tAlacak\tBorç Bakiye\tAlacak Bakiye',
      '1\tDÖNEN VARLIKLAR\t900\t400\t500\t0',
      '100\tKASA\t900,00\t400,00\t500,00\t0,00',
      '100 01\tMerkez kasa\t900,00\t400,00\t500,00\t',
      '120\tALICILAR\t10\t10\t0\t0',
      '500\tSERMAYE\t0\t500\t\t500,00',
      '\tTOPLAM\t1800\t800\t500\t500',
    ].join('\n')
    const t = readOpeningTable(text)
    expect(t.problem).toBeUndefined()
    expect(t.rows.map((r) => [r.line, r.code, r.balance.toDecimalString()])).toEqual([[5, '100.01', '500.00'], [7, '500', '-500.00']])
  })
  it('bakiye sütunu yoksa toplamların farkı alınır; başlıksız ve okunamayan tablo söylenir', () => {
    expect(readOpeningTable('Kod;Adı;Borç;Alacak;Cari Kodu\n320.05;Satıcı A;100,00;350,00;S-05').rows[0]).toMatchObject({ code: '320.05', partnerCode: 'S-05' })
    // Borç ve alacak toplamı yazmayan, yalnızca bakiye sütunlu tablo
    expect(readOpeningTable('Hesap Kodu\tHesap Adı\tBorç Bakiye\tAlacak Bakiyesi\r\n100\tKasa\t12.500,00\t\r\n500\tSermaye\t\t12.500,00').rows.map((r) => r.balance.toDecimalString())).toEqual(['12500.00', '-12500.00'])
    expect(readOpeningTable('100;Kasa;5;0').problem).toBe('columns')
    expect(readOpeningTable('').problem).toBe('empty')
    expect(readOpeningTable('Kod;Borç;Alacak\n100;x;0').unreadable).toEqual([2])
  })
})
