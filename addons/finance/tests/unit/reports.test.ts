/** Faturalanmamış sevk uyarısı (Modül Kitapçığı finance, iş kuralı 4) ve rapor dönemi. */
import { describe, expect, it } from 'vitest'
import { ListUninvoicedDispatches, type UninvoicedDispatchesDto } from '../../contracts/index.ts'
import { periodOf, reportQueryHandlers } from '../../application/reports.ts'

const dispatch = (dispatchNo: string, date: string) => ({
  dispatchNo,
  date,
  partnerId: 'p1',
  sourceNo: 'S-1',
  href: '/sales/orders/1',
})

async function list(dueDays: number | undefined, found: unknown): Promise<UninvoicedDispatchesDto> {
  const deps = {
    t: { settings: { findOne: async () => (dueDays === undefined ? undefined : { invoice_due_days: dueDays }) } },
    partners: { list: async () => [{ id: 'p1', code: 'C1', name: 'Delta' }] },
  }
  const handler = reportQueryHandlers(deps as never).find((h) => h.query === ListUninvoicedDispatches)!
  const ctx = { now: () => new Date('2026-12-24T09:00:00Z'), extensions: { provide: async () => found } }
  return (await handler.handle({} as never, ctx as never)) as UninvoicedDispatchesDto
}

describe('faturalanmamış sevkler', () => {
  const found = [dispatch('IRS-3', '2026-12-20'), dispatch('IRS-2', '2026-12-17'), dispatch('IRS-1', '2026-12-16')]

  it('yedinci gün süre içindedir, sekizinci gün uyarı verir; en eski sevk başta gelir', async () => {
    const r = await list(undefined, found)
    expect(r).toMatchObject({ available: true, dueDays: 7, overdueCount: 1 })
    expect(r.rows.map((x) => [x.dispatchNo, x.days, x.overdue])).toEqual([
      ['IRS-1', 8, true],
      ['IRS-2', 7, false],
      ['IRS-3', 4, false],
    ])
    expect(r.rows[0]!.partnerName).toBe('Delta')
  })

  it('süre ayarlanır, 0 uyarıyı kapatır; sales kurulu değilse liste yoktur', async () => {
    expect((await list(3, found)).overdueCount).toBe(3)
    expect((await list(0, found)).overdueCount).toBe(0)
    expect(await list(7, undefined)).toMatchObject({ available: false, rows: [] })
  })
})

describe('rapor dönemi', () => {
  it('boş uçlar içinde bulunulan aya tamamlanır', () => {
    expect(periodOf({}, '2026-12-24')).toEqual({ from: '2026-12-01', to: '2026-12-24' })
    expect(periodOf({ to: '2026-11-10' }, '2026-12-24')).toEqual({ from: '2026-11-01', to: '2026-11-10' })
    expect(periodOf({ from: '2027-01-05' }, '2026-12-24')).toEqual({ from: '2027-01-05', to: '2027-01-05' })
  })
})
