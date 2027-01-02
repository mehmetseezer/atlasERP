import { Money } from '@atlas/kernel'
import { describe, expect, it } from 'vitest'
import { byUrgency, collectionState, needsCall, type LastTalk } from '../../domain/collection.ts'
import { following, occurrences, type Plan } from '../../domain/planned.ts'
import { invoiceSignals, invoiceStages, type InvoiceFacts } from '../../application/progress.ts'

const TODAY = '2027-01-10'
const tl = (amount: string) => Money.parse(amount, 'TRY')
const talk = (more: Partial<LastTalk>): LastTalk => ({ result: 'follow_up', promiseDate: '', promiseAmount: '', followUpOn: '2027-01-12', paidSince: tl('0'), ...more })

describe('Tahsilat takibi', () => {
  it('söz günü geçip para gelmediyse söz tutulmamıştır; söz gününde hâlâ beklenir', () => {
    const promise = (promiseDate: string, paid = '0') => collectionState(talk({ result: 'promised', promiseDate, followUpOn: promiseDate, promiseAmount: '500.00', paidSince: tl(paid) }), TODAY)
    expect(promise('2027-01-09')).toBe('broken')
    expect(promise('2027-01-10')).toBe('promised')
    expect(promise('2027-01-09', '499.99')).toBe('broken')
    // Söz tutuldu ama borcun kalanı gecikmiş: yeniden görüşülür.
    expect(promise('2027-01-09', '500')).toBe('due')
    expect(promise('2027-01-20', '500')).toBe('due')
  })
  it('görüşülmemiş ve günü gelen müşteri aranır, itiraz ve bekleyen aranmaz', () => {
    expect(collectionState(undefined, TODAY)).toBe('new')
    expect(collectionState(talk({ followUpOn: TODAY }), TODAY)).toBe('due')
    expect(collectionState(talk({ result: 'disputed' }), TODAY)).toBe('disputed')
    expect(collectionState(talk({ result: 'disputed', followUpOn: TODAY }), TODAY)).toBe('due')
    expect(collectionState(talk({ result: 'reminded' }), TODAY)).toBe('waiting')
    expect((['broken', 'new', 'due', 'promised', 'disputed', 'waiting'] as const).filter(needsCall)).toEqual(['broken', 'new', 'due'])
  })
  it('önce tutulmayan söz, aynı durumda büyük tutar gelir', () => {
    const rows = [
      { id: 'a', state: 'new', overdue: tl('900') },
      { id: 'b', state: 'broken', overdue: tl('10') },
      { id: 'c', state: 'new', overdue: tl('1000') },
      { id: 'd', state: 'waiting', overdue: tl('5000') },
    ] as const
    expect([...rows].sort(byUrgency).map((r) => r.id)).toEqual(['b', 'c', 'a', 'd'])
  })
})

describe('Düzenli ödeme günleri', () => {
  const plan = (more: Partial<Plan> = {}): Plan => ({ frequency: 'monthly', nextDate: '2027-01-31', anchorDay: 31, endDate: '', ...more })
  it('kısa ayda ay sonuna kayar, sonraki ayda asıl gününe döner', () => {
    expect(occurrences(plan(), '2027-04-30')).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30'])
  })
  it('üç aylık ve yıllık adım atar; tek seferlik ve biten plan sürmez', () => {
    expect(following(plan({ frequency: 'quarterly', nextDate: '2027-11-15', anchorDay: 15 }))).toBe('2028-02-15')
    expect(following(plan({ frequency: 'yearly', nextDate: '2028-02-29', anchorDay: 29 }))).toBe('2029-02-28')
    expect(following(plan({ frequency: 'once' }))).toBeUndefined()
    expect(following(plan({ endDate: '2027-02-27' }))).toBeUndefined()
    expect(occurrences(plan({ endDate: '2027-02-28' }), '2027-12-31')).toEqual(['2027-01-31', '2027-02-28'])
  })
  it('faturası gelen ay ikinci kez sayılmaz', () => {
    expect(occurrences(plan(), '2027-03-31', new Set(['2027-02']))).toEqual(['2027-01-31', '2027-03-31'])
  })
})

describe('Faturanın ilerleyişi', () => {
  const facts = (more: Partial<InvoiceFacts> = {}): InvoiceFacts => ({ status: 'posted', collects: true, inApproval: false, lineCount: 1, numberMissing: false, canPost: true, open: true, partial: false, dueDate: '2027-01-30', today: TODAY, held: false, unapplied: false, ...more })
  const codes = (more: Partial<InvoiceFacts>) => invoiceSignals(facts(more)).map((s) => s.code)
  it('onay aşaması yalnızca onaya giden faturada vardır; iptalde aşama yoktur', () => {
    const stages = (status: string, inApproval: boolean, open = true) => invoiceStages({ status, inApproval, open }).map((s) => `${s.id}:${s.state}`)
    expect(stages('draft', false)).toEqual(['draft:current', 'posted:todo', 'payment:todo'])
    expect(stages('pending_approval', true)).toEqual(['draft:done', 'approval:current', 'posted:todo', 'payment:todo'])
    expect(stages('posted', false)).toEqual(['draft:done', 'posted:done', 'payment:current'])
    expect(stages('posted', true, false)).toEqual(['draft:done', 'approval:done', 'posted:done', 'payment:done'])
    expect(stages('cancelled', false)).toEqual([])
  })
  it('taslakta eksik olan, kesinleşende vade sıradaki iştir', () => {
    expect(codes({ status: 'draft', lineCount: 0 })).toEqual(['lines-missing'])
    expect(codes({ status: 'draft', numberMissing: true })).toEqual(['number-missing'])
    expect(codes({ status: 'draft', canPost: false })).toEqual(['waiting-post'])
    expect(codes({ dueDate: '2027-01-09', unapplied: true })).toEqual(['overdue', 'unapplied'])
    expect(codes({ dueDate: TODAY })).toEqual(['due-soon'])
    expect(codes({ dueDate: '2027-01-17' })).toEqual(['due-soon'])
    expect(codes({ dueDate: '2027-01-18' })).toEqual(['waiting-due'])
    expect(codes({ dueDate: '2027-01-09', held: true })).toEqual(['held'])
    expect(codes({ open: false })).toEqual([])
  })
})
