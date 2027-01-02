import { describe, expect, it } from 'vitest'
import { duplicateIndex } from '../../domain/duplicates.ts'
import { followUpReason, type FollowUpFacts } from '../../domain/follow-up.ts'
import { readCompanySize, readConsent, readIndustry, readLeadTable } from '../../application/lead-table.ts'

const rules = { silentDays: 14, leadResponseDays: 1, nextStepRule: true }
const TODAY = '2027-03-20'
const why = (over: Partial<FollowUpFacts>, set = rules) => followUpReason({ fresh: false, createdOn: '2027-03-15', lastTouch: null, nextOn: null, expectedClose: null, quoteFollowUp: null, ...over }, TODAY, set)

describe('takip nedeni (ADR-0084)', () => {
  it('günü gelen iş her şeyin önündedir', () => {
    expect(why({ nextOn: '2027-03-18', expectedClose: '2027-03-01' })).toEqual({ reason: 'overdue', days: 2 })
    expect(why({ nextOn: TODAY })).toEqual({ reason: 'today', days: 0 })
  })
  it('ileri tarihli plan kaydı susturur; geçmiş kapanış tarihi yine görünür', () => {
    expect(why({ nextOn: '2027-03-25', createdOn: '2026-01-01' })).toBeUndefined()
    expect(why({ nextOn: '2027-03-25', expectedClose: '2027-03-19' })).toEqual({ reason: 'closePassed', days: 1 })
    expect(why({ nextOn: '2027-03-25', expectedClose: TODAY })).toBeUndefined()
  })
  it('yeni aday arama süresini aşınca gecikir', () => {
    expect(why({ fresh: true, createdOn: '2027-03-19' })).toEqual({ reason: 'newLead', days: 1 })
    expect(why({ fresh: true, createdOn: '2027-03-18' })).toEqual({ reason: 'lateLead', days: 2 })
  })
  it('sessizlik son görüşmeden, görüşme yoksa açılıştan sayılır', () => {
    expect(why({ createdOn: '2026-01-01', lastTouch: '2027-03-07' })).toEqual({ reason: 'noNextStep', days: 13 })
    expect(why({ createdOn: '2026-01-01', lastTouch: '2027-03-06' })).toEqual({ reason: 'silent', days: 14 })
    expect(why({ createdOn: '2027-03-06' })).toEqual({ reason: 'silent', days: 14 })
    expect(why({}, { ...rules, nextStepRule: false })).toBeUndefined()
  })
  it('müşteride bekleyen teklif takip gününe kadar sessiz sayılmaz', () => {
    expect(why({ createdOn: '2026-01-01', quoteFollowUp: '2027-03-21' })).toBeUndefined()
    expect(why({ createdOn: '2026-01-01', quoteFollowUp: TODAY })).toEqual({ reason: 'quoteDue', days: 0 })
  })
})

describe('aday tablosu (ADR-0084)', () => {
  it('başlıkları Türkçe ek, harf ve noktalamaya bakmadan tanır; boş satırı atlar', () => {
    const { rows, missing } = readLeadTable('FİRMA ADI\tYetkili Kişi\tCep Telefonu\tE-Posta\tBilinmeyen\nDelta Gıda\tAli Er\t0532 1\ta@b.test\tx\n\t\t\t\t\nOmega\t\t\t\t')
    expect(missing).toBeNull()
    expect(rows.map((r) => [r.line, r.cells.company, r.cells.contact, r.cells.phone, r.cells.email])).toEqual([[2, 'Delta Gıda', 'Ali Er', '0532 1', 'a@b.test'], [expect.any(Number), 'Omega', '', '', '']])
  })
  it('şirket sütunu yoksa ve satır yoksa söyler', () => {
    expect(readLeadTable('Kişi\tTelefon\nAli\t1').missing).toBe('company')
    expect(readLeadTable('Şirket\tTelefon').missing).toBe('empty')
    expect(readLeadTable('  ').missing).toBe('empty')
  })
  it('seçenekleri adıyla okur; boş rıza verilmemiş sayılır', () => {
    expect(readIndustry('teknoloji')).toBe('technology')
    expect(readIndustry('uzay')).toBeNull()
    expect(readIndustry('')).toBeUndefined()
    expect(readCompanySize('Küçük')).toBe('small')
    expect([readConsent(''), readConsent('Evet'), readConsent('hayır'), readConsent('belki')]).toEqual([false, true, false, null])
  })
  it('mükerrer dizini listeye eklenen satırı da bulur', () => {
    const index = duplicateIndex([{ email: 'a@b.test', phone: '', name: 'Delta Gıda A.Ş.' }])
    expect(index.find({ email: '', phone: '', name: 'DELTA GIDA' })?.reasons).toEqual(['şirket adı'])
    expect(index.find({ email: '', phone: '0532 111 22 33', name: 'Omega' })).toBeUndefined()
    index.add({ email: '', phone: '+90 532 111 22 33', name: 'Sigma' })
    expect(index.find({ email: '', phone: '0532 111 22 33', name: 'Omega' })?.item.name).toBe('Sigma')
  })
})
