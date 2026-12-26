import { describe, expect, it } from 'vitest'
import { crossGroups, fillPeriods, periodKey, periodLabel, reportCharts, reportCuts } from '../src/index.ts'

describe('dönemler', () => {
  it('gün; hafta, ay, çeyrek ve yıla düşer', () => {
    expect((['day', 'week', 'month', 'quarter', 'year'] as const).map((p) => periodKey('2026-03-18', p))).toEqual(['2026-03-18', '2026-03-16', '2026-03', '2026-1', '2026'])
    // Pazar, önceki pazartesinin haftasındadır.
    expect(periodKey('2027-01-03', 'week')).toBe('2026-12-28')
    expect(periodLabel('2026-1', 'quarter')).toBe('2026-Ç1')
  })
  it('aradaki kayıtsız dönemler eklenir, boş anahtar atlanır', () => {
    expect(fillPeriods(['2026-02', '', '2025-11'], 'month')).toEqual(['2025-11', '2025-12', '2026-01', '2026-02'])
    expect(fillPeriods(['2025-3', '2026-1'], 'quarter')).toEqual(['2025-3', '2025-4', '2026-1'])
    expect(fillPeriods(['2026-02-23', '2026-03-09'], 'week')).toEqual(['2026-02-23', '2026-03-02', '2026-03-09'])
    expect(fillPeriods([], 'day')).toEqual([])
  })
})

const ROWS = [
  { month: '2026-01', status: 'open', partner: 'p1', total: '10.10' },
  { month: '2026-03', status: 'done', partner: 'p2', total: '5' },
  { month: '2026-03', status: 'open', partner: 'p1', total: '0.20' },
]
type Row = (typeof ROWS)[number]
const RULE = { groups: { month: (r: Row) => r.month, status: (r: Row) => r.status }, totals: { total: (r: Row) => r.total } }
const chartsOf = (input: { from?: string; to?: string; group?: string; split?: string }) =>
  reportCharts({
    report: { filters: [{ name: 'status', label: 'Durum' }], groups: [{ name: 'status', label: 'Durum' }, { name: 'month', label: 'Ay' }], totals: [{ name: 'total', label: 'Tutar' }] },
    input,
    data: { ...reportCuts(ROWS, RULE, input), groups: [] },
    digits: { total: 2 },
    label: (_, key) => key,
    query: new URLSearchParams({ from: '2026-01-10', group: 'status' }),
    action: '/r',
  })

describe('rapor grafikleri', () => {
  it('iki alana göre kırar, tutar kuruş kaybetmez', () => {
    const cells = crossGroups(ROWS, { group: (r) => r.partner, split: (r) => r.status, totals: RULE.totals })
    expect(cells.map((c) => [c.key, c.split, c.count, Number(c.totals.total)])).toEqual([['p1', 'open', 2, 10.3], ['p2', 'done', 1, 5]])
  })

  it('gruplama yoksa ay grafiği tam satırdır, kayıtsız ay sıfırdır, parça o ayın listesini açar', () => {
    const [month, status] = chartsOf({ from: '2026-01-10' })
    expect(month).toMatchObject({ title: 'Ay bazında', type: 'area', class: 'ax-chart--wide' })
    expect(month!.measures![0]!.items!.map((x) => x.value)).toEqual([10.1, 0, 5.2])
    // Raporun başlangıcı ayın ortasındaysa liste de oradan başlar.
    expect(month!.measures![0]!.items![0]!.href).toBe('/r?from=2026-01-10&to=2026-01-31')
    expect(status!.measures!.map((x) => x.label)).toEqual(['Tutar', 'Kayıt sayısı'])
    expect(status!.measures![0]!.items![0]).toMatchObject({ label: 'open', href: '/r?from=2026-01-10&f_status=open' })
  })

  it('kırılım seçilince her değer bir seridir', () => {
    const [only, ...rest] = chartsOf({ group: 'month', split: 'status' })
    expect(rest).toEqual([])
    expect(only).toMatchObject({ type: 'stacked' })
    expect(only!.measures![0]!.series!.map((s) => [s.name, s.values])).toEqual([['done', [0, 0, 5]], ['open', [10.1, 0, 0.2]]])
  })
})
