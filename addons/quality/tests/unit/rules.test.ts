/** Kalite kuralları: eşleştirme, örnekleme, ölçüm, karar, hazır AQL tabloları. */
import { describe, expect, it } from 'vitest'
import { STANDARD_TABLES, aqlTableProblems } from '../../domain/aql-table.ts'
import { decide, serialsOf, type Findings } from '../../domain/decision.ts'
import { matchPlan } from '../../domain/matching.ts'
import { evaluate } from '../../domain/measurement.ts'
import { planProblems } from '../../domain/plan.ts'
import { sampleOf } from '../../domain/sampling.ts'
import { partiesOf } from '../../application/inspection-open.ts'

const tableOf = (code: string) => STANDARD_TABLES.find((t) => t.code === code)!.rows.map(([lotFrom, lotTo, sampleSize, acceptNumber]) => ({ lotFrom, lotTo, sampleSize, acceptNumber }))

describe('quality · kurallar', () => {
  it('eşleştirme: tedarikçisi ya da iş merkezi uymayan plan elenir, özel olan önce gelir', () => {
    const plan = (id: string, over = {}) => ({ id, productId: null, categoryId: null, supplierId: null, workcenterId: '', ...over })
    const target = { productId: 'p', categoryIds: ['alt', 'ust'], supplierId: 's', workcenterId: 'w1' }
    const pick = (...plans: ReturnType<typeof plan>[]) => matchPlan(plans, target)?.id
    expect(pick(plan('a', { productId: 'p', supplierId: 'x' }), plan('b', { categoryId: 'ust' }))).toBe('b')
    expect(pick(plan('a', { categoryId: 'ust' }), plan('b', { categoryId: 'alt' }))).toBe('b')
    expect(pick(plan('a', { categoryId: 'alt' }), plan('b', { categoryId: 'ust', supplierId: 's' }))).toBe('b')
    expect(pick(plan('a', { productId: 'p' }), plan('b', { productId: 'p', workcenterId: 'w1' }))).toBe('b')
    expect(pick(plan('a', { productId: 'p', workcenterId: 'w2' }), plan('b'))).toBeUndefined()
  })

  it('örnekleme: yukarı yuvarlanır, partiyi aşmaz, en az birdir', () => {
    expect(sampleOf('all', '12.5', null, []).sampleSize).toBe(13)
    expect(sampleOf('fixed', '3', '5', []).sampleSize).toBe(3)
    expect(sampleOf('percent', '101', '10', []).sampleSize).toBe(11)
    expect(sampleOf('percent', '1', '0.5', []).sampleSize).toBe(1)
    expect(sampleOf('aql', '1000', null, tableOf('AQL-10'))).toEqual({ sampleSize: 80, acceptNumber: 2 })
    expect(sampleOf('aql', '2', null, tableOf('AQL-25'))).toEqual({ sampleSize: 2, acceptNumber: 0 })
    expect(sampleOf('aql', '1', null, tableOf('AQL-25'))).toEqual({ sampleSize: 1, acceptNumber: 0 })
    expect(sampleOf('aql', '900000', null, tableOf('AQL-40'))).toEqual({ sampleSize: 315, acceptNumber: 21 })
  })

  it('hazır AQL tabloları boşluksuzdur; kopuk ve ters aralık yakalanır', () => {
    for (const t of STANDARD_TABLES) expect(aqlTableProblems(tableOf(t.code))).toEqual([])
    expect(aqlTableProblems([{ lotFrom: 2, lotTo: 50, sampleSize: 5, acceptNumber: 0 }, { lotFrom: 52, sampleSize: 8, acceptNumber: 0 }])).toHaveLength(1)
    expect(aqlTableProblems([{ lotFrom: 2, sampleSize: 5, acceptNumber: 0 }, { lotFrom: 52, sampleSize: 8, acceptNumber: 0 }])).toHaveLength(1)
    expect(aqlTableProblems([{ lotFrom: 9, lotTo: 5, sampleSize: 5, acceptNumber: 0 }])).toHaveLength(1)
  })

  it('ölçüm: sınır değer uygundur, tek taraflı limit çalışır', () => {
    const c = { kind: 'measure', lowerLimit: '-0.5', upperLimit: null }
    expect(evaluate(c, '-0,5')).toEqual({ value: '-0.5', passed: true })
    expect(evaluate(c, '-0.5001')).toMatchObject({ passed: false })
    expect(evaluate(c, '1.23456')).toHaveProperty('problem')
    expect(evaluate({ kind: 'select', choices: 'A,B', accepted: 'A' }, 'C')).toHaveProperty('problem')
    expect(evaluate({ kind: 'pass_fail' }, 'no')).toEqual({ value: 'no', passed: false })
  })

  it('plan özellikleri: ters limit, limit dışı hedef ve eksik seçenek reddedilir', () => {
    const bad = (over: Record<string, unknown>) => planProblems([{ name: 'X', kind: 'measure', ...over } as never])
    expect(bad({ lowerLimit: '2', upperLimit: '1' })).toHaveLength(1)
    expect(bad({ lowerLimit: '1', upperLimit: '2', nominal: '3' })).toHaveLength(1)
    expect(bad({ kind: 'select', choices: 'A', accepted: 'A' })).toHaveLength(1)
    expect(bad({ kind: 'select', choices: 'A, B', accepted: 'C' })).toHaveLength(1)
    expect(bad({ upperLimit: '2' })).toEqual([])
  })

  it('karar: tam ret ölçüm beklemez, kısmi ret bekler; seri listesi miktarı tutmalıdır', () => {
    const f: Findings = { lotQty: '10', acceptNumber: 0, missing: 3, defects: 1, criticalDefects: 0, criticalRejectsAll: true, serials: [] }
    const reject = (qtyRejected: string, rejectedSerials: string[] = []) => ({ kind: 'reject', qtyRejected, rejectedSerials }) as const
    expect(decide(f, reject('10'))).toEqual({ accepted: '0', rejected: '10' })
    expect(decide(f, reject('4'))).toHaveProperty('problem')
    expect(decide({ ...f, missing: 0 }, reject('0.5'))).toEqual({ accepted: '9.5', rejected: '0.5' })
    expect(decide({ ...f, missing: 0 }, { kind: 'deviate' })).toEqual({ accepted: '10', rejected: '0' })
    expect(decide({ ...f, missing: 0, serials: ['A', 'B'], lotQty: '2' }, reject('1', ['B']))).toEqual({ accepted: '1', rejected: '1' })
    expect(serialsOf('S1, S2\nS2;S3 ')).toEqual(['S1', 'S2', 'S3'])
  })

  it('muayene partileri: birer adetlik lotlar seri sanılmaz', () => {
    const line = { variantId: 'v', qty: '2', lots: [{ code: 'L1', qty: '1' }, { code: 'L2', qty: '1' }] }
    expect(partiesOf(line, 'lot').map((p) => p.lotNo)).toEqual(['L1', 'L2'])
    expect(partiesOf(line, 'serial')).toEqual([{ qty: '2', lotNo: '', serials: 'L1\nL2' }])
  })
})
