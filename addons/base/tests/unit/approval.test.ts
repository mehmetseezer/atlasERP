import { describe, expect, it } from 'vitest'
import {
  canAct,
  delegationCovers,
  pickActor,
  ruleMatches,
  selectRule,
  stepComplete,
  toScaled,
  type RuleCandidate,
} from '../../domain/approval.ts'

const rule = (over: Partial<RuleCandidate>): RuleCandidate => ({
  id: 'r1',
  priority: 100,
  documentType: 'sales.order',
  minAmount: null,
  maxAmount: null,
  currency: null,
  isActive: true,
  ...over,
})

describe('onay kuralları', () => {
  it('ondalık tutarlar kayan nokta hatası olmadan karşılaştırılır', () => {
    expect(toScaled('100000')).toBe(1_000_000_000n)
    expect(toScaled('0.1') + toScaled('0.2')).toBe(toScaled('0.3'))
    expect(toScaled('-5.25')).toBe(-52_500n)
    expect(() => toScaled('1.23456')).toThrow()
  })

  it('alt sınır dahil, üst sınır hariç', () => {
    const r = rule({ minAmount: '100000', currency: 'TRY' })
    const subject = (amount: string) => ({ documentType: 'sales.order', amount, currency: 'TRY' })
    expect(ruleMatches(r, subject('99999.9999'))).toBe(false)
    expect(ruleMatches(r, subject('100000'))).toBe(true)
    const below = rule({ maxAmount: '100000', currency: 'TRY' })
    expect(ruleMatches(below, subject('100000'))).toBe(false)
    expect(ruleMatches(below, subject('99999.99'))).toBe(true)
  })

  it('para birimi, belge türü ve pasif kural eşleşmeyi engeller', () => {
    const r = rule({ minAmount: '10', currency: 'TRY' })
    expect(ruleMatches(r, { documentType: 'sales.order', amount: '50', currency: 'USD' })).toBe(false)
    expect(ruleMatches(r, { documentType: 'purchase.order', amount: '50', currency: 'TRY' })).toBe(false)
    expect(ruleMatches({ ...r, isActive: false }, { documentType: 'sales.order', amount: '50', currency: 'TRY' })).toBe(
      false
    )
    // Tutar koşulu olan kural tutarsız belgeye uygulanmaz; koşulsuz kural uygulanır.
    expect(ruleMatches(r, { documentType: 'sales.order', amount: null, currency: null })).toBe(false)
    expect(ruleMatches(rule({}), { documentType: 'sales.order', amount: null, currency: null })).toBe(true)
  })

  it('öncelik sırasıyla ilk eşleşen kural seçilir', () => {
    const rules = [
      rule({ id: 'genel', priority: 50 }),
      rule({ id: 'buyuk', priority: 10, minAmount: '100000', currency: 'TRY' }),
    ]
    expect(selectRule(rules, { documentType: 'sales.order', amount: '250000', currency: 'TRY' })?.id).toBe('buyuk')
    expect(selectRule(rules, { documentType: 'sales.order', amount: '5000', currency: 'TRY' })?.id).toBe('genel')
    expect(selectRule(rules, { documentType: 'stock.transfer', amount: '5000', currency: 'TRY' })).toBeUndefined()
  })

  it('adım tamamlanması: herhangi biri tek onayla, herkes hepsiyle', () => {
    expect(stepComplete({ approverType: 'role_any', approvers: ['a', 'b'], approvedBy: ['b'] })).toBe(true)
    expect(stepComplete({ approverType: 'role_all', approvers: ['a', 'b'], approvedBy: ['b'] })).toBe(false)
    expect(stepComplete({ approverType: 'role_all', approvers: ['a', 'b'], approvedBy: ['a', 'b'] })).toBe(true)
    expect(stepComplete({ approverType: 'user', approvers: ['a'], approvedBy: [] })).toBe(false)
  })

  it('kendi belgesini onaylayamaz; onaylayıcı olmayan ve iki kez onaylayan reddedilir', () => {
    const step = { approverType: 'role_all' as const, approvers: ['a', 'b'], approvedBy: ['a'] }
    expect(canAct({ status: 'pending', requestedBy: 'a', userId: 'a', step })).toBe('own-document')
    expect(canAct({ status: 'pending', requestedBy: 'x', userId: 'c', step })).toBe('not-approver')
    expect(canAct({ status: 'pending', requestedBy: 'x', userId: 'a', step })).toBe('already-acted')
    expect(canAct({ status: 'approved', requestedBy: 'x', userId: 'b', step })).toBe('not-pending')
    expect(canAct({ status: 'pending', requestedBy: 'x', userId: 'b', step })).toBeNull()
  })

  it('vekâlet: tarih aralığı iki uç dahil, belge türü süzgeci boşsa hepsi', () => {
    const d = { validFrom: '2026-07-01', validTo: '2026-07-15', documentTypes: [] as string[] }
    expect(delegationCovers(d, 'sales.order', '2026-07-01')).toBe(true)
    expect(delegationCovers(d, 'sales.order', '2026-07-15')).toBe(true)
    expect(delegationCovers(d, 'sales.order', '2026-07-16')).toBe(false)
    expect(delegationCovers({ ...d, documentTypes: ['sales.quotation'] }, 'sales.order', '2026-07-05')).toBe(false)
  })

  it('vekil, onay vermemiş ilk vekâlet verenin yerine işlem yapar; kendisi onaylayıcıysa kendisi', () => {
    const step = { approverType: 'role_any' as const, approvers: ['a', 'b'], approvedBy: ['a'] }
    expect(pickActor('a', step, new Set())).toEqual({ as: 'a', onBehalfOf: null })
    expect(pickActor('v', step, new Set(['a', 'b']))).toEqual({ as: 'b', onBehalfOf: 'b' })
    expect(pickActor('v', step, new Set(['a']))).toEqual({ as: 'a', onBehalfOf: 'a' })
    expect(pickActor('v', step, new Set(['z']))).toEqual({ as: 'v', onBehalfOf: null })
  })
})
