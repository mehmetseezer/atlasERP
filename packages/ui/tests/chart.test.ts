import { describe, expect, it } from 'vitest'
// @ts-expect-error düz JS modülü
import * as m from '../js/lib/chart_model.js'
// @ts-expect-error düz JS modülü
import { chartOption } from '../js/lib/chart_option.js'

const theme = { font: 'x', ink: '#111111', ink2: '#555555', line: '#dddddd', surface: '#ffffff', empty: '#eeeeee', series: Array.from({ length: 8 }, (_, i) => `#00000${i}`), ramp: ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0f3f80'] }
const items = (...values: number[]) => values.map((value, i) => ({ label: `K${i}`, value }))
const column = (label: string, kind: string, texts: string[], hrefs: string[] = []) => ({ label, kind, texts, hrefs })

describe('grafik modeli', () => {
  it('yalnızca veriye uyan türler sunulur', () => {
    const negative = m.typesFor(m.chartModel({ items: items(4, -2, 3) }))
    expect(negative).toContain('column')
    expect(negative).not.toContain('donut')
    expect(m.typesFor(m.chartModel({ items: items(4, 2, 3) }))).toContain('donut')
    expect(m.typesFor(m.chartModel({ labels: ['a', 'b'], series: [{ name: 'x', values: [1, 2] }, { name: 'y', values: [3, 4] }] }))).toEqual(expect.arrayContaining(['stacked', 'heatmap']))
    expect(m.chooseType(m.chartModel({ items: items(4, -2, 3) }), 'donut')).not.toBe('donut')
  })

  it('sığmayan kalemler "Diğer" olur, toplam değişmez', () => {
    const shown = m.visibleItems(m.chartModel({ items: items(...Array.from({ length: 30 }, (_, i) => i + 1)), limit: 5 }), 'bar')
    expect(shown.labels).toHaveLength(5)
    expect(shown.labels.at(-1)).toBe('Diğer (26)')
    expect(shown.series[0].values.reduce((a: number, b: number) => a + b)).toBe(465)
  })

  it('sekizden çok seri katlanır; toplanamayan değerlerde katlanmaz, gizlenen söylenir', () => {
    const series = Array.from({ length: 10 }, (_, i) => ({ name: `S${i}`, values: [i + 1] }))
    const folded = m.chartModel({ labels: ['a'], series })
    expect(folded.series).toHaveLength(8)
    expect(folded.series.at(-1)).toMatchObject({ name: 'Diğer (3)', values: [6] })
    expect(m.chartModel({ labels: ['a'], series, additive: false })).toMatchObject({ hidden: 2 })
  })

  it('kayıt kodu yalnızca adlar ayrı kalıyorsa eksenden düşer', () => {
    const named = (...labels: string[]) => m.shortNames(m.chartModel({ items: labels.map((label) => ({ label, value: 1 })) })).labels
    expect(named('CR-000001 · Delta', 'CR-000002 · Ege')).toEqual(['Delta', 'Ege'])
    expect(named('CR-000001 · Delta', 'CR-000002 · Delta')).toEqual(['CR-000001 · Delta', 'CR-000002 · Delta'])
    expect(named('10 · İlk görüşme')).toEqual(['10 · İlk görüşme'])
  })

  it('özet sayılar toplanamayan ölçüde toplam göstermez, histogramda hiç yazılmaz', () => {
    expect(m.chartStats(m.chartModel({ items: items(2, 4) })).map((s: { value: number }) => s.value)).toEqual([6, 3, 4, 2])
    expect(m.chartStats(m.chartModel({ items: items(2, 4), additive: false }))[0].label).toBe('Ortalama')
    expect(m.chartStats(m.chartModel({ items: items(2, 4) }), 'histogram')).toEqual([])
  })

  it('eğilim çizgisi en küçük kareler doğrusudur', () => {
    expect(m.trendLine([1, 3, 5])).toEqual([1, 3, 5])
  })
})

describe('tablodan grafik', () => {
  it('Türkçe yazılmış tutarları gruplayıp toplar, tek satırlık grup kaydına bağlanır', () => {
    const columns = [column('Cari', 'text', ['Ayşe', 'Can', 'Ayşe'], ['/a', '/b', '/c']), column('Tutar', 'number', ['1.000,50', '20,00', '9,50'])]
    expect(m.tableSpec(columns, { label: 'Cari', values: ['Tutar'] }).items).toEqual([{ label: 'Ayşe', value: 1010, href: '' }, { label: 'Can', value: 20, href: '/b' }])
  })

  it('aylar sıraya girer, kayıtsız ay sıfır görünür', () => {
    const spec = m.tableSpec([column('Ay', 'text', ['2026-11', '2026-09'])], { label: 'Ay' })
    expect(spec).toMatchObject({ ordered: true, items: [{ label: '09.2026', value: 1 }, { label: '10.2026', value: 0 }, { label: '11.2026', value: 1 }] })
  })
})

describe('çizim', () => {
  const single = { items: items(5, 3, 2) }
  const multi = { labels: ['a', 'b', 'c'], series: [{ name: 'x', values: [1, 2, 3] }, { name: 'y', values: [3, 4, 5] }, { name: 'z', values: [3, 4, 5] }] }
  const days = { items: [{ label: '01.03.2026', value: 3 }, { label: '05.03.2026', value: 1 }] }
  it('her tür uygun veriyle hatasız kurulur', () => {
    const drawn = new Set<string>()
    for (const spec of [
      single, multi, days,
      { items: [{ label: 'a', value: 3, target: 5 }, { label: 'b', value: 3, target: 5 }] },
      { items: [{ label: 'a', value: 3 }], target: 5 },
      { items: [{ label: '01.2026', value: 3 }, { label: '02.2026', value: 4 }] },
      { labels: ['01.2026', '02.2026'], series: multi.series.map((s) => ({ ...s, values: [1, 2] })) },
      { points: [{ x: 1, y: 2, label: 'a' }] },
      { boxes: [{ label: 'a', values: [1, 2, 3, 4, 5] }] },
    ]) {
      const model = m.chartModel(spec)
      for (const type of Object.keys(m.CHART_TYPES).filter((t) => m.fits(model, t))) {
        expect([chartOption(model, type, theme, { width: 700 }).series].flat().length, type).toBeGreaterThan(0)
        drawn.add(type)
      }
    }
    expect(Object.keys(m.CHART_TYPES).filter((t) => !drawn.has(t))).toEqual([])
  })

  it('ipucu kayıt adındaki HTML çalıştırmaz', () => {
    const option = chartOption(m.chartModel({ items: [{ label: '<img src=x onerror=1>', value: 1 }, { label: 'b', value: 2 }, { label: 'c', value: 2 }] }), 'donut', theme, { width: 700 })
    const [slice] = option.series[0].data
    expect(option.tooltip.formatter({ name: '<img src=x onerror=1>', color: '#000', value: 1, dataIndex: 0, data: slice })).not.toContain('<img')
  })
})
