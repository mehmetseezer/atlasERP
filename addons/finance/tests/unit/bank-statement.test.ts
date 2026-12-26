/** Banka ekstresi okuyucuları ve satır önerisi (Modül Kitapçığı finance, iş kuralı 12; kabul 9). */
import { Money } from '@atlas/kernel'
import { describe, expect, it } from 'vitest'
import { parseBankAmount, parseStatement } from '../../application/bank-files.ts'
import { mentions, suggest, suggestAll, type MatchContext, type MatchLine } from '../../domain/bank-match.ts'

const IBAN = 'TR330006100519786457841326'
const tl = (v: string) => Money.parse(v, 'TRY')

describe('ekstre dosyaları', () => {
  it('Türkçe ve İngilizce yazılmış tutarı okur', () => {
    const read = ['1.234,56', '1,234.56', '1234.5', '-12,50 TL', '(100)', '1.250', '1.234.567,8', '10-', 'abc', '1.23.4'].map(parseBankAmount)
    expect(read).toEqual(['1234.56', '1234.56', '1234.50', '-12.50', '-100.00', '1250.00', '1234567.80', '-10.00', undefined, undefined])
  })

  it('CSV: başlıktan önceki satırları atlar, en yeni üstteyse sırayı çevirir, bakiyeyi çıkarır', () => {
    const s = parseStatement(
      `Hesap;${IBAN}\nDönem;01.01.2026 - 31.01.2026\n\nTarih;Açıklama;Tutar;Bakiye;Dekont No\n16.01.2026;"Kira; ocak";-1.000,00;1.500,00;D2\n15.01.2026 10:30;SF-2026-000001 ödemesi;2.000,00;2.500,00;D1\nToplam;;1.000,00;;\n`.replace('Toplam;', ';')
    )
    expect(s).toMatchObject({ format: 'csv', iban: IBAN, opening: '500.00', closing: '1500.00' })
    expect(s.lines.map((l) => [l.date, l.amount, l.description, l.reference])).toEqual([
      ['2026-01-15', '2000.00', 'SF-2026-000001 ödemesi', 'D1'],
      ['2026-01-16', '-1000.00', 'Kira; ocak', 'D2'],
    ])
  })

  it('CSV: borç ve alacak sütunları banka gözündendir; tanınmayan başlık ve bozuk tutar söylenir', () => {
    const s = parseStatement('İşlem Tarihi,Borç,Alacak\n2026-01-15,"1.000,50",\n2026-01-16,,20\n')
    expect(s.lines.map((l) => l.amount)).toEqual(['-1000.50', '20.00'])
    expect(s.opening).toBe('')
    expect(() => parseStatement('a;b\n1;2')).toThrow(/başlığı tanınmadı/)
    expect(() => parseStatement('Tarih;Tutar\n15.01.2026;bin lira')).toThrow(/2\. satırın tutarı/)
    expect(() => parseStatement('Tarih;Tutar\n31.02.2026;5')).toThrow(/2\. satırın tarihi/)
  })

  const mt940 = (closing: string) =>
    [`:20:EKSTRE`, `:25:${IBAN}`, ':28C:1/1', ':60F:C251231TRY1000,', ':61:2601020102C1500,50NTRFSF-2026-000001//B1', `:86:?20Fatura ?21odemesi?31${IBAN}?32Nordwind?33 GmbH`, ':61:2601011231D500,NMSCNONREF//B2', ':86:Hesap isletim ucreti', `:62F:C260102TRY${closing}`, '-'].join('\r\n')

  it('MT940: bakiye, yön, yıl dönümü ve parçalı açıklama', () => {
    const s = parseStatement(mt940('2000,50'))
    expect(s).toMatchObject({ format: 'mt940', iban: IBAN, currency: 'TRY', opening: '1000.00', closing: '2000.50' })
    expect(s.lines).toEqual([
      { date: '2026-01-02', valueDate: '2026-01-02', amount: '1500.50', description: 'Fatura odemesi', iban: IBAN, name: 'Nordwind GmbH', reference: 'SF-2026-000001' },
      { date: '2025-12-31', valueDate: '2026-01-01', amount: '-500.00', description: 'Hesap isletim ucreti', iban: '', name: '', reference: 'B2' },
    ])
  })
  it('bakiyesi tutmayan ekstre reddedilir', () => {
    expect(() => parseStatement(mt940('9,'))).toThrow(/Ekstre tutmuyor/)
  })

  const camt = (body: string) => `<?xml version="1.0"?><n:Document xmlns:n="urn:iso"><n:BkToCstmrStmt><n:Stmt><n:Acct><n:Id><n:IBAN>${IBAN}</n:IBAN></n:Id><n:Ccy>EUR</n:Ccy></n:Acct>${body}</n:Stmt></n:BkToCstmrStmt></n:Document>`
  const bal = (code: string, amount: string) => `<n:Bal><n:Tp><n:CdOrPrtry><n:Cd>${code}</n:Cd></n:CdOrPrtry></n:Tp><n:Amt Ccy="EUR">${amount}</n:Amt><n:CdtDbtInd>CRDT</n:CdtDbtInd></n:Bal>`
  it('CAMT.053: karşı taraf yöne göre okunur, DTD ve bozuk dosya reddedilir', () => {
    const s = parseStatement(
      camt(
        `${bal('OPBD', '100')}${bal('CLBD', '75.50')}<n:Ntry><n:Amt Ccy="EUR">24.50</n:Amt><n:CdtDbtInd>DBIT</n:CdtDbtInd><n:BookgDt><n:Dt>2026-01-05</n:Dt></n:BookgDt><n:NtryDtls><n:TxDtls><n:Refs><n:EndToEndId>NOTPROVIDED</n:EndToEndId></n:Refs><n:RltdPties><n:Dbtr><n:Nm>Biz</n:Nm></n:Dbtr><n:Cdtr><n:Nm>Demir &amp; Çelik</n:Nm></n:Cdtr><n:CdtrAcct><n:Id><n:IBAN>${IBAN}</n:IBAN></n:Id></n:CdtrAcct></n:RltdPties><n:RmtInf><n:Ustrd>AF-9</n:Ustrd></n:RmtInf></n:TxDtls></n:NtryDtls></n:Ntry>`
      )
    )
    expect(s).toMatchObject({ format: 'camt053', currency: 'EUR', opening: '100.00', closing: '75.50' })
    expect(s.lines).toEqual([{ date: '2026-01-05', valueDate: '2026-01-05', amount: '-24.50', description: 'AF-9', iban: IBAN, name: 'Demir & Çelik', reference: '' }])
    expect(() => parseStatement('<!DOCTYPE x [<!ENTITY a "b">]><Document/>')).toThrow(/DTD/)
    expect(() => parseStatement('<Document><a></Document>')).toThrow(/bozuk/)
    expect(() => parseStatement('<Document/>')).toThrow(/CAMT\.053/)
  })
})

describe('satır önerisi (iş kuralı 12)', () => {
  const line = (over: Partial<MatchLine> = {}): MatchLine => ({ date: '2026-01-15', amount: tl('1200'), description: '', iban: '', name: '', reference: '', ...over })
  const invoice = (id: string, partnerId: string, residual: string, side: 'in' | 'out' = 'in') => ({ id, partnerId, number: `SF-2026-${id}`, dueDate: '2026-01-14', side, residual: tl(residual) })
  const context = (over: Partial<MatchContext> = {}): MatchContext => ({
    moves: [],
    invoices: [invoice('000001', 'A', '1200'), invoice('000002', 'B', '5000')],
    rules: [],
    partnerByIban: new Map([[IBAN, 'B']]),
    ownAccounts: new Map(),
    toleranceDays: 3,
    toleranceAmount: tl('0'),
    ...over,
  })

  it('belge numarası yazım farkıyla da bulunur, başka numaranın içinde aranmaz', () => {
    expect(mentions('odeme sf 2026 000001 icin', 'SF-2026-000001')).toBe(true)
    expect(mentions('SF2026000001', 'SF-2026-000001')).toBe(true)
    expect(mentions('SF-2026-0000012', 'SF-2026-000001')).toBe(false)
    expect(mentions('12 adet', '12')).toBe(false)
  })

  it('referans tutar ve IBAN önerisinden önce gelir', () => {
    expect(suggest(line({ description: 'SF-2026-000001', iban: IBAN }), context())).toEqual({ kind: 'payment', partnerId: 'A', invoiceId: '000001', by: 'reference' })
    expect(suggest(line({ iban: IBAN }), context())).toEqual({ kind: 'payment', partnerId: 'B', invoiceId: null, by: 'iban' })
    expect(suggest(line(), context())).toEqual({ kind: 'payment', partnerId: 'A', invoiceId: '000001', by: 'amount' })
  })

  it('fatura açık tutarını aşan ödeme yalnızca cariye önerilir; çıkış satış faturasıyla eşleşmez', () => {
    expect(suggest(line({ amount: tl('1500'), description: 'SF-2026-000001' }), context())).toMatchObject({ partnerId: 'A', invoiceId: null })
    expect(suggest(line({ amount: tl('-1200'), description: 'SF-2026-000001' }), context())).toBeUndefined()
  })

  it('elle girilmiş tahsilat varsa yeni kayıt yerine o önerilir', () => {
    const moves = [{ id: 'M', date: '2026-01-14', amount: tl('1200'), docNo: 'TH-2026-000001', partnerId: 'A' }]
    expect(suggest(line({ description: 'SF-2026-000001' }), context({ moves }))).toEqual({ kind: 'move', moveId: 'M', by: 'reference' })
    expect(suggest(line({ date: '2026-02-20', invoices: [] } as never), context({ moves, invoices: [] }))).toBeUndefined()
  })

  it('kural yöne göre çalışır; kendi hesabına giden para virmandır', () => {
    const rules = [{ id: 'R', field: 'description' as const, pattern: 'İŞLETİM ÜCRETİ', direction: 'out' as const, action: 'entry' as const, partnerId: '' }]
    expect(suggest(line({ amount: tl('-15'), description: 'Hesap işletim ücreti' }), context({ rules }))).toEqual({ kind: 'entry', by: 'rule' })
    expect(suggest(line({ amount: tl('15'), description: 'Hesap işletim ücreti' }), context({ rules }))).toBeUndefined()
    expect(suggest(line({ amount: tl('-15'), iban: IBAN }), context({ ownAccounts: new Map([[IBAN, 'X']]) }))).toEqual({ kind: 'transfer', accountId: 'X', by: 'iban' })
  })

  it('iki aday varsa tahmin etmez; bir hareket iki satıra önerilmez', () => {
    expect(suggest(line(), context({ invoices: [invoice('000001', 'A', '1200'), invoice('000002', 'B', '1200')] }))).toBeUndefined()
    const moves = [{ id: 'M', date: '2026-01-15', amount: tl('1200'), docNo: 'KF-2026-000001', partnerId: '' }]
    const [a, b] = [line(), line()]
    const found = suggestAll([a, b], context({ moves, invoices: [] }))
    expect([found.get(a)?.kind, found.get(b)]).toEqual(['move', undefined])
  })
})
