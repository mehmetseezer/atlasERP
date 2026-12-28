import { describe, expect, it } from 'vitest'
import { elapsedOf, levelOf, progressOf, setupOf, signalsOf, type HealthFacts } from '../../domain/health.ts'

const facts = (over: Partial<HealthFacts> = {}): HealthFacts => ({
  status: 'active',
  billingType: 'fixed',
  endDate: '2026-06-30',
  today: '2026-05-01',
  members: 2,
  tasks: { total: 4, done: 1, late: 0, unassigned: 0, unplanned: 0 },
  progressPercent: 50,
  elapsedPercent: 50,
  budgetPercent: 40,
  alertPercent: 80,
  waitingTime: 0,
  lateMilestones: 0,
  readyToInvoice: false,
  unpricedTime: false,
  unplannedContract: false,
  billingReady: true,
  ...over,
})
const codes = (over: Partial<HealthFacts>) => signalsOf(facts(over)).map((s) => s.code)

describe('proje sağlığı', () => {
  it('ilerleme biten işin tahmini süreye oranıdır; üst görev sayılmaz', () => {
    const tasks = [
      { id: 'a', parentId: null, done: false, estimate: 100 },
      { id: 'b', parentId: 'a', done: true, estimate: 30 },
      { id: 'c', parentId: 'a', done: false, estimate: 10 },
    ]
    expect(progressOf(tasks)).toBe(75)
    // Bir işin bile tahmini yoksa işler eşit sayılır.
    expect(progressOf(tasks.map((t) => (t.id === 'c' ? { ...t, estimate: 0 } : t)))).toBe(50)
    expect(progressOf([])).toBeNull()
  })

  it('geçen süre proje tarihlerinin dışına taşmaz', () => {
    expect(elapsedOf('2026-01-01', '2026-01-11', '2026-01-06')).toBe(50)
    expect(elapsedOf('2026-01-01', '2026-01-11', '2025-12-01')).toBe(0)
    expect(elapsedOf('2026-01-01', '2026-01-11', '2027-01-01')).toBe(100)
    expect(elapsedOf('2026-01-01', null, '2026-01-06')).toBeNull()
  })

  it('sorunu olmayan proje yolundadır; gecikme ve bütçe aşımı müdahale ister', () => {
    expect(signalsOf(facts())).toEqual([])
    expect(levelOf(signalsOf(facts()))).toBe('good')
    expect(codes({ budgetPercent: 85 })).toEqual(['budget-alert'])
    expect(levelOf(signalsOf(facts({ budgetPercent: 85 })))).toBe('risk')
    expect(codes({ budgetPercent: 100 })).toEqual(['budget-over'])
    expect(levelOf(signalsOf(facts({ budgetPercent: 100 })))).toBe('critical')
    expect(codes({ alertPercent: 0, budgetPercent: 99 })).toEqual([])
    expect(codes({ elapsedPercent: 70 })).toEqual(['behind'])
    expect(codes({ today: '2026-07-01', elapsedPercent: 100 })).toEqual(['overdue'])
  })

  it('bütün görevler bitince kapanış önerilir; bekleyen onay ya da fatura varsa önce onlar', () => {
    const finished = { tasks: { total: 2, done: 2, late: 0, unassigned: 0, unplanned: 0 }, progressPercent: 100 }
    expect(codes(finished)).toEqual(['ready-to-close'])
    expect(codes({ ...finished, waitingTime: 1 })).toEqual(['time-waiting'])
    expect(codes({ ...finished, readyToInvoice: true })).toEqual(['ready-to-invoice'])
  })

  it('kapanan projede yalnızca fatura, hazırlıktakinde yalnızca onay ve fatura konusu kalır; iptalde konu yoktur', () => {
    const busy = { waitingTime: 1, readyToInvoice: true, budgetPercent: 120 }
    expect(codes({ ...busy, status: 'done' })).toEqual(['ready-to-invoice'])
    expect(codes({ ...busy, status: 'draft' })).toEqual(['time-waiting', 'ready-to-invoice'])
    expect(codes({ ...busy, status: 'cancelled' })).toEqual([])
  })

  it('hazırlık adımları', () => {
    expect(setupOf(facts({ members: 0, budgetPercent: null })).filter((s) => !s.done).map((s) => s.id)).toEqual(['team', 'budget'])
  })
})
