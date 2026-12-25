/** Bakım kurallarının hesapları: hedef tarih, sayaç, kontrol, maliyet ve göstergeler. */
import { describe, expect, it } from 'vitest'
import { firstSuspect, workcenterState } from '../../application/workcenter-sync.ts'
import { format, parse, QTY } from '../../domain/decimal.ts'
import { totalAfter } from '../../domain/meter.ts'
import { performance } from '../../domain/performance.ts'
import { addInterval, isDue, nextDueDate, nextDueTotal } from '../../domain/schedule.ts'
import { checkResult, laborCost, lineCost, minutesBetween, returnedValue, unanswered, unitCostOf } from '../../domain/work.ts'

describe('sonraki hedef', () => {
  it('kabul 1: 1 Mart’ta biten 30 günlük bakımın hedefi 31 Mart, iş emri 24 Mart’ta açılır', () => {
    const due = nextDueDate({ due: '2026-02-20', count: 30, unit: 'day' }, '2026-03-01', 'completion')
    expect(due).toBe('2026-03-31')
    expect(isDue(due, '2026-03-23', 7)).toBe(false)
    expect(isDue(due, '2026-03-24', 7)).toBe(true)
  })

  it('plan tarihinden sayımda geciken ya da erken biten bakım takvimi kaydırmaz, geçmiş hedefler atlanır', () => {
    const plan = { due: '2026-01-31', count: 1, unit: 'month' } as const
    expect(nextDueDate(plan, '2026-02-05', 'plan')).toBe('2026-02-28')
    expect(nextDueDate(plan, '2026-03-02', 'plan')).toBe('2026-03-31')
    expect(nextDueDate(plan, '2026-01-25', 'plan')).toBe('2026-02-28')
  })

  it('ay sonu ve artık yıl', () => {
    expect(addInterval('2028-02-29', 1, 'year')).toBe('2029-02-28')
    expect(addInterval('2026-11-30', 3, 'month')).toBe('2027-02-28')
    expect(addInterval('2026-12-25', 2, 'week')).toBe('2027-01-08')
  })

  it('sayaç eşiği her zaman bugünkü toplamın ilerisindedir', () => {
    expect(nextDueTotal({ due: '500', interval: '500' }, '510', 'completion')).toBe('1010')
    expect(nextDueTotal({ due: '500', interval: '500' }, '510', 'plan')).toBe('1000')
    expect(nextDueTotal({ due: '500', interval: '500' }, '1600', 'plan')).toBe('2000')
    expect(nextDueTotal({ due: '500', interval: '500' }, '500', 'plan')).toBe('1000')
  })
})

describe('sayaç', () => {
  it('toplam, gösterge farkı kadar artar; değişen sayaç toplamı sürdürür', () => {
    expect(totalAfter(undefined, '5000', false)).toBe('5000')
    expect(totalAfter({ value: '5000', total: '5000' }, '5010.5', false)).toBe('5010.5')
    expect(totalAfter({ value: '5010.5', total: '5010.5' }, '20', true)).toBe('5030.5')
    expect(totalAfter({ value: '20', total: '5030.5' }, '19', false)).toBeUndefined()
  })
})

describe('kontrol, süre ve maliyet', () => {
  it('uygun değil ve sınır dışı ölçüm bulgudur', () => {
    const limits = { minValue: '2', maxValue: '6' }
    expect(checkResult({ kind: 'yes_no', answer: 'no', minValue: null, maxValue: null })).toBe('failed')
    expect(checkResult({ kind: 'measure', answer: '6', ...limits })).toBe('ok')
    expect(checkResult({ kind: 'measure', answer: '6.01', ...limits })).toBe('failed')
    expect(checkResult({ kind: 'measure', answer: '', ...limits })).toBe('open')
  })

  it('yalnızca zorunlu boş maddeler sayılır', () => {
    const c = { kind: 'yes_no', minValue: null, maxValue: null } as const
    expect(unanswered([{ ...c, mandatory: true, answer: '' }, { ...c, mandatory: false, answer: '' }, { ...c, mandatory: true, answer: 'no' }])).toBe(1)
  })

  it('tutarlar kuruşa yuvarlanır, iadede kalan kaybolmaz', () => {
    expect(laborCost(50, '100')).toBe('83.33')
    expect(lineCost('2', '45.125')).toBe('90.25')
    expect(returnedValue('100.00', '3', '1')).toBe('33.33')
    expect(returnedValue('66.67', '2', '2')).toBe('66.67')
    expect(unitCostOf('33.33', '3')).toBe('11.11')
    expect(minutesBetween('2026-01-01T10:00:00.000Z', '2026-01-01T11:30:59.000Z')).toBe(90)
  })

  it('ondalık okuma yarımı yukarı yuvarlar', () => {
    expect(format(parse('0.00005', QTY), QTY)).toBe('0.0001')
    expect(format(parse('-1.5', QTY), QTY)).toBe('-1.5')
    expect(format(parse('100', QTY), QTY)).toBe('100')
  })
})

describe('göstergeler', () => {
  const [from, to] = ['2026-01-01T00:00:00.000Z', '2026-01-11T00:00:00.000Z']

  it('MTBF çalışma süresinin, MTTR arıza duruşunun arıza sayısına oranıdır; dönem dışı kısım sayılmaz', () => {
    const p = performance(
      [
        { startedAt: '2026-01-02T00:00:00.000Z', endedAt: '2026-01-02T10:00:00.000Z', kind: 'breakdown' },
        { startedAt: '2026-01-10T22:00:00.000Z', endedAt: null, kind: 'breakdown' },
        { startedAt: '2025-12-31T20:00:00.000Z', endedAt: '2026-01-01T04:00:00.000Z', kind: 'maintenance' },
      ],
      [{ dueOn: '2026-01-05', doneOn: '2026-01-05' }, { dueOn: '2026-01-06', doneOn: '2026-01-07' }, { dueOn: '2026-01-08', doneOn: null }],
      from,
      to
    )
    expect(p).toEqual({ failures: 2, breakdownMinutes: 720, maintenanceMinutes: 240, mtbf: (14400 - 960) / 2, mttr: 360, compliance: 33 })
  })

  it('arıza ve hedef yoksa oran da yoktur', () => {
    expect(performance([], [], from, to)).toMatchObject({ failures: 0, mtbf: null, mttr: null, compliance: null })
  })
})

describe('iş merkezi', () => {
  it('bağlı ekipmanlardan en kötü durumdaki belirler', () => {
    expect(workcenterState([{ status: 'operational' }, { status: 'in_maintenance' }])).toBe('maintenance')
    expect(workcenterState([{ status: 'down' }, { status: 'in_maintenance' }])).toBe('down')
    expect(workcenterState([{ status: 'operational' }])).toBe('active')
  })
  it('arıza en kritik ekipmana yazılır', () => {
    expect(firstSuspect([{ code: 'B1', criticality: 'B' }, { code: 'Z9', criticality: 'A' }, { code: 'C1', criticality: 'A' }])?.code).toBe('C1')
  })
})
