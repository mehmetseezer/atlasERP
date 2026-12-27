/**
 * Grafik verisi ve türü → ECharts ayarı. Kurallar: tek değer ekseni (çift eksen yok), seri renkleri sabit sırada,
 * büyüklük tek renk tonuyla, yazılar metin renginde. Etiketler kullanıcı verisidir; ipucuna yazılırken kaçırılır.
 */
import { __ } from '../lib/i18n.js'
import { numberLocale } from './format.js'
import { average, formatValue, isoDay, running, shortNames, shortValue, textAt, trendLine, visibleItems } from './chart_model.js'

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c])
const total = (list) => list.reduce((a, b) => a + b, 0)
const percent = (part, whole) => `%${(whole ? (part / whole) * 100 : 0).toLocaleString(numberLocale(), { maximumFractionDigits: 1 })}`

const row = (color, name, value, note = '') =>
  `<div class="ax-chart-tip__row">${color ? `<i style="background:${esc(color)}"></i>` : ''}<span>${esc(name)}</span><b>${esc(value)}</b>${note ? `<small>${esc(note)}</small>` : ''}</div>`
const tip = (title, rows) => `<div class="ax-chart-tip"><strong>${esc(title)}</strong>${rows.join('')}</div>`

/** Kategori adları sığıyorsa hepsi yazılır, uzun olan kısaltılır. */
const spread = (view, n) => {
  const each = ((view.width || 800) - 60) / Math.max(1, n)
  return each >= 44 ? { interval: 0, hideOverlap: false, width: Math.min(140, each - 6), overflow: 'truncate' } : { width: 70, overflow: 'truncate', rotate: 35 }
}

/** Yakınlaştırma çubuğu bu kadar dönemden sonra çıkar. */
const ZOOM_FROM = 24

/**
 * @param theme { series: string[], ink, ink2, line, surface, ramp: string[], up, down, neutral, font }
 * @param view { average, trend, values, compact, width, motion }
 */
export function chartOption(source, type, theme, view = {}) {
  const model = visibleItems(shortNames(source), type)
  const ctx = { model, type, theme, view, narrow: (view.width || 800) < 520 }
  const option = (DRAW[type] || cartesian)(ctx)
  return {
    animation: view.motion !== false,
    animationDuration: 350,
    color: theme.series,
    textStyle: { fontFamily: theme.font, fontSize: 12, color: theme.ink },
    aria: { enabled: true, label: { enabled: false }, decal: { show: Boolean(view.patterns) } },
    ...option,
    tooltip: {
      confine: true,
      backgroundColor: theme.surface,
      borderColor: theme.line,
      borderWidth: 1,
      padding: [8, 10],
      textStyle: { color: theme.ink, fontSize: 12 },
      ...option.tooltip,
    },
  }
}

const axisLabel = (theme, more = {}) => ({ color: theme.ink2, fontSize: 11, hideOverlap: true, ...more })
const legend = ({ theme, model }, more = {}) => ({
  type: 'scroll',
  top: 0,
  left: 0,
  itemWidth: 10,
  itemHeight: 10,
  icon: 'roundRect',
  textStyle: { color: theme.ink2, fontSize: 12 },
  pageIconColor: theme.ink2,
  pageTextStyle: { color: theme.ink2 },
  data: model.series.map((s) => s.name),
  ...more,
})
const colorOf = (theme, i) => theme.series[i % theme.series.length]
const linked = (href) => (href ? { href, cursor: 'pointer' } : { cursor: 'default' })

// --- Eksenli türler -----------------------------------------------------------------------------

const LINES = ['line', 'area', 'stacked-area', 'step', 'cumulative']
const STACKS = ['stacked', 'stacked-bar', 'percent', 'stacked-area']

function cartesian({ model, type, theme, view, narrow }) {
  const lines = LINES.includes(type)
  const stacked = STACKS.includes(type)
  const share = type === 'percent'
  const flat = type === 'bar' || type === 'stacked-bar' || type === 'bullet'
  const sums = model.labels.map((_, i) => total(model.series.map((s) => s.values[i])))
  const multi = model.series.length > 1
  const zoom = !flat && model.labels.length > ZOOM_FROM
  const values = (s) => (type === 'cumulative' ? running(s.values) : share ? s.values.map((v, i) => (sums[i] ? (v / sums[i]) * 100 : 0)) : s.values)
  const last = model.series.length - 1

  const series = model.series.map((s, i) => {
    const color = s.other ? theme.neutral : colorOf(theme, i)
    const drawn = values(s)
    const data = drawn.map((value, k) => ({ value, ...linked(s.hrefs[k]) }))
    if (lines)
      return {
        name: s.name,
        type: 'line',
        data,
        ...(stacked ? { stack: 'all' } : {}),
        ...(type === 'step' ? { step: 'end' } : {}),
        symbol: 'circle',
        symbolSize: 8,
        showSymbol: model.labels.length <= 16 && !stacked,
        lineStyle: { width: 2, color },
        itemStyle: { color, borderColor: theme.surface, borderWidth: 2 },
        ...(type === 'area' || stacked ? { areaStyle: { color, opacity: stacked ? 0.55 : 0.14 } } : {}),
        emphasis: { focus: multi ? 'series' : 'none' },
        ...(view.values && !stacked ? { label: { show: true, position: 'top', color: theme.ink2, fontSize: 11, formatter: (p) => shortValue(p.value, model) } } : {}),
      }
    const round = 4
    const ends = (v) => (flat ? (v < 0 ? [round, 0, 0, round] : [0, round, round, 0]) : v < 0 ? [0, 0, round, round] : [round, round, 0, 0])
    const outer = !stacked || i === last
    return {
      name: s.name,
      type: 'bar',
      ...(stacked ? { stack: 'all' } : {}),
      barMaxWidth: type === 'histogram' ? undefined : flat ? 22 : 40,
      ...(type === 'histogram' ? { barCategoryGap: 2 } : { barCategoryGap: '32%' }),
      barGap: '8%',
      data: data.map((d, k) => ({
        ...d,
        itemStyle: { ...(outer ? { borderRadius: ends(d.value) } : {}), ...(!multi && model.labels[k].startsWith('Diğer (') ? { color: theme.neutral } : {}) },
      })),
      itemStyle: { color, ...(stacked ? { borderColor: theme.surface, borderWidth: 1 } : {}) },
      emphasis: { focus: multi ? 'series' : 'none' },
      ...(view.values || (flat && !multi)
        ? {
            label: {
              show: true,
              position: stacked ? 'inside' : flat ? 'right' : 'top',
              color: theme.ink2,
              fontSize: 11,
              formatter: (p) => (share ? percent(p.value, 100) : flat && !multi && !narrow ? textAt(model, s, p.dataIndex) : shortValue(p.value, model)),
            },
            labelLayout: { hideOverlap: true },
          }
        : {}),
    }
  })

  const single = !multi && !share ? values(model.series[0]) : []
  const marks = []
  if (model.target !== undefined && !share) marks.push({ value: model.target, label: model.targetLabel, color: theme.up })
  if (view.average && single.length) marks.push({ value: average(single), label: __('Ortalama'), color: theme.ink2 })
  if (marks.length && series.length)
    series[0].markLine = {
      silent: true,
      symbol: 'none',
      data: marks.map((m, i) => ({
        [flat ? 'xAxis' : 'yAxis']: m.value,
        lineStyle: { color: m.color, type: 'dashed', width: 1.5 },
        label: { position: flat ? 'end' : i ? 'insideStartTop' : 'insideEndTop', color: theme.ink, fontSize: 11, formatter: `${m.label}: ${formatValue(m.value, model)}` },
      })),
    }
  if (view.trend && single.length > 2 && !flat)
    series.push({ name: __('Eğilim'), type: 'line', data: trendLine(single), symbol: 'none', silent: true, lineStyle: { color: theme.ink2, width: 1.5, type: 'dotted' }, itemStyle: { color: theme.ink2 } })
  if (type === 'bullet')
    series.push({
      name: model.targetLabel,
      type: 'scatter',
      symbol: 'rect',
      symbolSize: [3, 22],
      itemStyle: { color: theme.ink },
      data: model.series[0].targets.flatMap((t, i) => (t === undefined ? [] : [[t, i]])),
      z: 5,
    })

  const category = {
    type: 'category',
    data: model.labels,
    boundaryGap: !lines,
    axisLine: { lineStyle: { color: theme.line } },
    axisTick: { show: false },
    axisLabel: axisLabel(theme, flat ? { width: Math.min(180, (view.width || 800) * 0.34), overflow: 'truncate', hideOverlap: false, interval: 0 } : model.ordered ? {} : spread(view, model.labels.length)),
    ...(flat ? { inverse: true } : {}),
  }
  const value = {
    type: 'value',
    ...(share ? { max: 100, interval: 25 } : {}),
    splitNumber: 4,
    ...(model.digits === 0 || model.digits === undefined ? { minInterval: 1 } : {}),
    axisLabel: axisLabel(theme, { formatter: (v) => (share ? `%${v}` : shortValue(v, model)) }),
    splitLine: { lineStyle: { color: theme.line } },
  }
  const top = multi ? 34 : view.values || marks.length ? 22 : 12
  return {
    grid: { left: 4, right: flat && !multi ? (narrow ? 48 : 90) : 14, top, bottom: zoom ? 38 : 4, outerBoundsMode: 'same', outerBoundsContain: 'axisLabel' },
    ...(multi ? { legend: legend({ theme, model }) } : {}),
    xAxis: flat ? value : category,
    yAxis: flat ? category : value,
    ...(zoom
      ? {
          dataZoom: [
            {
              type: 'slider',
              height: 20,
              bottom: 4,
              // Son dönemler açık gelir; öncesi çubukla görülür.
              startValue: Math.max(0, model.labels.length - ZOOM_FROM),
              endValue: model.labels.length - 1,
              borderColor: theme.line,
              fillerColor: `${theme.series[0]}22`,
              handleStyle: { color: theme.surface, borderColor: theme.ink2 },
              moveHandleSize: 0,
              textStyle: { color: theme.ink2, fontSize: 10 },
              dataBackground: { lineStyle: { color: theme.line }, areaStyle: { color: theme.line } },
              selectedDataBackground: { lineStyle: { color: theme.series[0] }, areaStyle: { color: theme.series[0], opacity: 0.15 } },
            },
          ],
        }
      : {}),
    series,
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: lines ? 'line' : 'shadow', lineStyle: { color: theme.ink2 }, shadowStyle: { color: theme.ink2, opacity: 0.08 } },
      formatter: (params) => {
        const i = params[0].dataIndex
        const shown = new Set(params.map((p) => p.seriesName))
        const rows = model.series
          .map((s, k) => ({ s, k, v: s.values[i] }))
          .filter((x) => shown.has(x.s.name))
          .map(({ s, k, v }) => {
            const text = type === 'cumulative' ? formatValue(running(s.values)[i], model) : textAt(model, s, i)
            return row(s.other ? theme.neutral : colorOf(theme, k), multi ? s.name : s.name || __('Değer'), text, stacked ? percent(v, sums[i]) : '')
          })
        const goal = type === 'bullet' ? model.series[0].targets[i] : undefined
        if (goal !== undefined) rows.push(row(theme.ink, model.targetLabel, formatValue(goal, model), percent(model.series[0].values[i], goal)))
        if (stacked) rows.push(row('', __('Toplam'), formatValue(sums[i], model)))
        if (!multi && model.ordered && i > 0 && !['cumulative', 'histogram'].includes(type)) {
          const [now, before] = [model.series[0].values[i], model.series[0].values[i - 1]]
          if (before > 0) rows.push(row('', __('Öncekine göre'), `${now >= before ? '+' : '−'}${percent(Math.abs(now - before), before)}`))
        }
        return tip(model.labels[i], rows)
      },
    },
  }
}

/** Her kalem bir öncekinin bittiği yerden başlar; son çubuk toplamdır. */
function waterfall(ctx) {
  const { model, theme } = ctx
  const [s] = model.series
  const ends = running(s.values)
  const starts = s.values.map((v, i) => ends[i] - v)
  const sum = ends.at(-1) ?? 0
  const labels = [...model.labels, __('Toplam')]
  const base = cartesian({ ...ctx, type: 'column', view: { width: ctx.view.width }, model: { ...model, target: undefined, labels, series: [{ ...s, values: [...s.values, sum] }] } })
  const bars = [...s.values.map((v, i) => ({ from: starts[i], to: ends[i], color: v < 0 ? theme.down : theme.up })), { from: 0, to: sum, color: theme.series[0] }]
  const mark = (color, label) => ({ name: label, itemStyle: { color } })
  return {
    ...base,
    grid: { ...base.grid, top: 34 },
    legend: { ...legend(ctx), selectedMode: false, data: [__('Artış'), __('Azalış'), __('Toplam')] },
    xAxis: { ...base.xAxis, axisLabel: axisLabel(theme, spread(ctx.view, labels.length)) },
    series: [
      {
        type: 'custom',
        data: bars.map((b, i) => ({ value: [i, b.from, b.to], ...linked(s.hrefs[i]) })),
        encode: { x: 0, y: [1, 2] },
        renderItem: (params, api) => {
          const b = bars[params.dataIndex]
          const [x, y0] = api.coord([api.value(0), b.from])
          const [, y1] = api.coord([api.value(0), b.to])
          const width = Math.min(40, api.size([1, 0])[0] * 0.64)
          return { type: 'rect', shape: { x: x - width / 2, y: Math.min(y0, y1), width, height: Math.max(1, Math.abs(y1 - y0)), r: 3 }, style: { fill: b.color } }
        },
      },
      // Açıklama kutusu özel çizimden renk alamaz; boş seriler yalnızca onun içindir.
      { type: 'bar', data: [], ...mark(theme.up, __('Artış')) },
      { type: 'bar', data: [], ...mark(theme.down, __('Azalış')) },
      { type: 'bar', data: [], ...mark(theme.series[0], __('Toplam')) },
    ],
    tooltip: {
      trigger: 'item',
      formatter: ({ dataIndex: i }) =>
        i === labels.length - 1
          ? tip(__('Toplam'), [row(theme.series[0], s.name || __('Değer'), formatValue(sum, model))])
          : tip(labels[i], [row(bars[i].color, s.values[i] < 0 ? __('Azalış') : __('Artış'), textAt(model, s, i)), row('', __('Birikimli'), formatValue(ends[i], model))]),
    },
  }
}

/** Çubuk da çizgi de payı gösterir; ikisi aynı yüzde ekseninde okunur. */
function pareto(ctx) {
  const { model, theme } = ctx
  const [s] = model.series
  const sum = total(s.values)
  const share = s.values.map((v) => (sum ? (v / sum) * 100 : 0))
  const names = [__('Pay'), __('Birikimli pay')]
  const base = cartesian({ ...ctx, type: 'column', view: { width: ctx.view.width }, model: { ...model, target: undefined, unit: '%', digits: 0, series: [{ ...s, name: names[0], values: share }] } })
  return {
    ...base,
    grid: { ...base.grid, top: 34 },
    legend: { ...legend(ctx), data: names },
    yAxis: { ...base.yAxis, max: 100, interval: 25 },
    series: [
      { ...base.series[0], name: names[0] },
      { name: names[1], type: 'line', data: running(share), symbol: 'circle', symbolSize: 8, lineStyle: { width: 2, color: theme.series[1] }, itemStyle: { color: theme.series[1], borderColor: theme.surface, borderWidth: 2 } },
    ],
    tooltip: {
      ...base.tooltip,
      formatter: (params) => {
        const i = params[0].dataIndex
        return tip(model.labels[i], [row(theme.series[0], s.name || __('Değer'), textAt(model, s, i), percent(s.values[i], sum)), row(theme.series[1], names[1], percent(running(s.values)[i], sum))])
      },
    },
  }
}

// --- Bütünün parçaları --------------------------------------------------------------------------

const slices = ({ model, theme }) =>
  model.labels.map((name, i) => ({
    name,
    value: model.series[0].values[i],
    text: textAt(model, model.series[0], i),
    ...linked(model.series[0].hrefs[i]),
    itemStyle: { color: name.startsWith('Diğer (') ? theme.neutral : colorOf(theme, i) },
  }))
const shareTip = (sum) => ({ trigger: 'item', formatter: (p) => tip(p.name, [row(p.color, __('Değer'), p.data.text, percent(p.value, sum))]) })

function round(ctx) {
  const { model, type, theme, view, narrow } = ctx
  const data = slices(ctx)
  const sum = total(data.map((x) => x.value))
  const byName = new Map(data.map((x) => [x.name, x]))
  const ring = type === 'donut'
  // Dar grafikte açıklama değeri yazmaz; ipucunda ve tabloda vardır.
  const width = view.width || 800
  const center = narrow ? ['23%', '50%'] : ['26%', '50%']
  const size = Math.round(Math.min((view.height || 240) * 0.9, width * (narrow ? 0.42 : 0.46)) / 2)
  const nameWidth = narrow ? Math.max(60, width * 0.5 - 76) : Math.min(260, width * 0.48 - 170)
  const cut = (name) => (name.length > nameWidth / 6.4 ? `${name.slice(0, Math.floor(nameWidth / 6.4) - 1)}…` : name)
  return {
    legend: {
      ...legend(ctx, { orient: 'vertical', left: narrow ? '49%' : '52%', top: 'middle', itemGap: 10 }),
      data: data.map((x) => x.name),
      formatter: (name) => {
        const x = byName.get(name)
        return `{n|${cut(name)}}${narrow ? '' : `{v|${x.text}}`}{p|${percent(x.value, sum)}}`
      },
      textStyle: { color: theme.ink2, rich: { n: { width: nameWidth, color: theme.ink2 }, v: { width: 96, align: 'right', color: theme.ink }, p: { width: 46, align: 'right', color: narrow ? theme.ink : theme.ink2 } } },
    },
    series: [
      {
        type: 'pie',
        data,
        center,
        radius: [Math.round(ring ? size * 0.64 : type === 'rose' ? size * 0.18 : 0), size],
        ...(type === 'rose' ? { roseType: 'radius' } : {}),
        itemStyle: { borderColor: theme.surface, borderWidth: 2, borderRadius: 3 },
        label: ring
          ? { show: true, position: 'center', formatter: () => `{a|${shortValue(sum, model)}}\n{b|Toplam}`, rich: { a: { fontSize: 20, fontWeight: 600, color: theme.ink, lineHeight: 26 }, b: { fontSize: 11, color: theme.ink2 } } }
          : { show: Boolean(view.values), position: 'inside', color: '#fff', formatter: (p) => percent(p.value, sum) },
        labelLine: { show: false },
        emphasis: { scaleSize: 4 },
      },
    ],
    tooltip: shareTip(sum),
  }
}

function funnel(ctx) {
  const { model, theme, narrow } = ctx
  const data = slices(ctx).map((x, i, all) => ({ ...x, itemStyle: { color: theme.ramp[Math.max(3, theme.ramp.length - 1 - Math.round((i / Math.max(1, all.length - 1)) * (theme.ramp.length - 4)))] } }))
  const first = data[0]?.value || 0
  return {
    series: [
      {
        type: 'funnel',
        data,
        left: 4,
        right: narrow ? 110 : 220,
        top: 6,
        bottom: 6,
        minSize: '6%',
        gap: 2,
        sort: 'descending',
        itemStyle: { borderWidth: 0 },
        labelLine: { show: true, length: 10, lineStyle: { color: theme.line } },
        label: { position: 'right', color: theme.ink, width: narrow ? 100 : 205, overflow: 'truncate', formatter: (p) => `${p.name}  ${narrow ? shortValue(p.value, model) : p.data.text}` },
      },
    ],
    tooltip: {
      trigger: 'item',
      formatter: (p) => {
        const before = data[p.dataIndex - 1]?.value
        return tip(p.name, [row(p.color, __('Değer'), p.data.text), row('', __('İlk adıma göre'), percent(p.value, first)), ...(before ? [row('', __('Önceki adıma göre'), percent(p.value, before))] : [])])
      },
    },
  }
}

const rampColor = (theme, value, max) => theme.ramp[Math.min(theme.ramp.length - 1, Math.floor((max ? value / max : 0) * theme.ramp.length))]
/** Koyu zeminli kutuda açık yazı, açıkta koyu yazı */
const inkOn = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16))
  return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? '#191919' : '#ffffff'
}

function treemap(ctx) {
  const { theme } = ctx
  const data = slices(ctx)
  const max = Math.max(...data.map((x) => x.value))
  const sum = total(data.map((x) => x.value))
  return {
    series: [
      {
        type: 'treemap',
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
        roam: false,
        nodeClick: false,
        breadcrumb: { show: false },
        itemStyle: { borderColor: theme.surface, gapWidth: 2, borderRadius: 3 },
        data: data.map((x) => {
          const color = x.name.startsWith('Diğer (') ? theme.neutral : rampColor(theme, x.value, max)
          return { ...x, itemStyle: { color }, label: { color: inkOn(color) } }
        }),
        label: { formatter: (p) => `${p.name}\n${p.data.text}`, fontSize: 12, lineHeight: 17, overflow: 'truncate' },
      },
    ],
    tooltip: shareTip(sum),
  }
}

function sunburst({ model, theme }) {
  const data = model.series.map((s, i) => {
    const color = s.other ? theme.neutral : colorOf(theme, i)
    return {
      name: s.name,
      value: total(s.values),
      itemStyle: { color },
      children: model.labels.flatMap((label, k) => (s.values[k] > 0 ? [{ name: label, value: s.values[k], text: textAt(model, s, k), ...linked(s.hrefs[k]), itemStyle: { color, opacity: 0.6 } }] : [])),
    }
  })
  const sum = total(data.map((x) => x.value))
  return {
    series: [
      {
        type: 'sunburst',
        data,
        radius: ['18%', '96%'],
        nodeClick: false,
        sort: undefined,
        itemStyle: { borderColor: theme.surface, borderWidth: 2 },
        label: { color: theme.ink, fontSize: 11, minAngle: 14, width: 70, overflow: 'truncate' },
      },
    ],
    tooltip: { trigger: 'item', formatter: (p) => (p.name ? tip(p.treePathInfo.slice(1).map((x) => x.name).join(' › '), [row(p.color, __('Değer'), p.data.text ?? formatValue(p.value, model), percent(p.value, sum))]) : '') },
  }
}

/** Soldaki gruptan sağdaki kırılıma akan miktar */
function sankey({ model, theme, narrow }) {
  const left = (label) => `s:${label}`
  const right = (name) => `h:${name}`
  const text = (id) => id.slice(2)
  return {
    series: [
      {
        type: 'sankey',
        left: 4,
        right: narrow ? 90 : 150,
        top: 8,
        bottom: 8,
        nodeWidth: 12,
        nodeGap: 10,
        draggable: false,
        emphasis: { focus: 'adjacency' },
        data: [
          ...model.labels.filter((_, i) => model.series.some((s) => s.values[i] > 0)).map((label) => ({ name: left(label), itemStyle: { color: theme.ink2 } })),
          ...model.series.map((s, i) => ({ s, i })).filter(({ s }) => total(s.values) > 0).map(({ s, i }) => ({ name: right(s.name), itemStyle: { color: s.other ? theme.neutral : colorOf(theme, i) } })),
        ],
        links: model.labels.flatMap((label, i) => model.series.filter((s) => s.values[i] > 0).map((s) => ({ source: left(label), target: right(s.name), value: s.values[i], ...linked(s.hrefs[i]) }))),
        lineStyle: { color: 'target', opacity: 0.35, curveness: 0.5 },
        label: { color: theme.ink, fontSize: 11, formatter: (p) => text(p.name), width: narrow ? 84 : 140, overflow: 'truncate' },
      },
    ],
    tooltip: {
      trigger: 'item',
      formatter: (p) => (p.dataType === 'edge' ? tip(`${text(p.data.source)} → ${text(p.data.target)}`, [row('', __('Değer'), formatValue(p.value, model))]) : tip(text(p.name), [row(p.color, __('Toplam'), formatValue(p.value, model))])),
    },
  }
}

function radar(ctx) {
  const { model, theme } = ctx
  const max = Math.max(...model.series.flatMap((s) => s.values)) || 1
  const multi = model.series.length > 1
  return {
    ...(multi ? { legend: legend(ctx) } : {}),
    radar: {
      center: ['50%', multi ? '56%' : '52%'],
      radius: '66%',
      indicator: model.labels.map((name) => ({ name, max })),
      axisName: { color: theme.ink2, fontSize: 11, width: 90, overflow: 'truncate' },
      splitNumber: 4,
      splitLine: { lineStyle: { color: theme.line } },
      splitArea: { show: false },
      axisLine: { lineStyle: { color: theme.line } },
    },
    series: [
      {
        type: 'radar',
        symbolSize: 6,
        data: model.series.map((s, i) => {
          const color = s.other ? theme.neutral : colorOf(theme, i)
          return { name: s.name || __('Değer'), value: s.values, lineStyle: { width: 2, color }, itemStyle: { color }, areaStyle: { color, opacity: 0.12 } }
        }),
      },
    ],
    tooltip: {
      trigger: 'item',
      formatter: (p) => {
        const s = model.series[p.dataIndex]
        return tip(p.name, model.labels.map((label, i) => row(p.color, label, textAt(model, s, i))))
      },
    },
  }
}

// --- Yoğunluk, dağılım ve göstergeler -----------------------------------------------------------

const scale = (theme, model, max, more) => ({
  min: 0,
  max: max || 1,
  calculable: false,
  orient: 'horizontal',
  itemWidth: 10,
  itemHeight: 110,
  left: 'right',
  textStyle: { color: theme.ink2, fontSize: 11 },
  text: [shortValue(max, model), '0'],
  inRange: { color: theme.ramp },
  ...more,
})

function heatmap(ctx) {
  const { model, theme, view, narrow } = ctx
  const max = Math.max(...model.series.flatMap((s) => s.values))
  const axis = { axisLine: { show: false }, axisTick: { show: false }, splitLine: { show: false } }
  return {
    grid: { left: 4, right: 4, top: 4, bottom: 34, outerBoundsMode: 'same', outerBoundsContain: 'axisLabel' },
    xAxis: { type: 'category', data: model.labels, ...axis, axisLabel: axisLabel(theme, { width: 90, overflow: 'truncate' }) },
    yAxis: { type: 'category', data: model.series.map((s) => s.name), inverse: true, ...axis, axisLabel: axisLabel(theme, { width: narrow ? 90 : 160, overflow: 'truncate', interval: 0, hideOverlap: false }) },
    visualMap: scale(theme, model, max, { bottom: 0 }),
    series: [
      {
        type: 'heatmap',
        data: model.series.flatMap((s, y) =>
          s.values.map((v, x) => ({ value: [x, y, v], ...linked(s.hrefs[x]), label: { show: view.values !== false && model.labels.length <= (narrow ? 5 : 14), color: inkOn(rampColor(theme, v, max)) } }))
        ),
        label: { fontSize: 11, formatter: (p) => (p.value[2] ? shortValue(p.value[2], model) : '') },
        itemStyle: { borderColor: theme.surface, borderWidth: 2, borderRadius: 3 },
      },
    ],
    tooltip: {
      trigger: 'item',
      formatter: (p) => {
        const [x, y] = p.value
        return tip(`${model.series[y].name} · ${model.labels[x]}`, [row(p.color, __('Değer'), textAt(model, model.series[y], x))])
      },
    },
  }
}

const MONTHS = [__('Oca'), __('Şub'), __('Mar'), __('Nis'), __('May'), __('Haz'), __('Tem'), __('Ağu'), __('Eyl'), __('Eki'), __('Kas'), __('Ara')]

/** Her gün bir kare; en çok son on iki ay */
function calendar({ model, theme, narrow }) {
  const [s] = model.series
  const days = model.labels.map((label, i) => ({ value: [isoDay(label), s.values[i]], i, ...linked(s.hrefs[i]) }))
  const last = days.map((d) => d.value[0]).toSorted().at(-1)
  const back = new Date(`${last}T00:00:00Z`)
  back.setUTCMonth(back.getUTCMonth() - (narrow ? 4 : 11), 1)
  const from = back.toISOString().slice(0, 10)
  const shown = days.filter((d) => d.value[0] >= from)
  const max = Math.max(...shown.map((d) => d.value[1]))
  return {
    calendar: {
      top: 24,
      left: 34,
      right: 6,
      bottom: 34,
      range: [from, last],
      cellSize: ['auto', 'auto'],
      itemStyle: { color: theme.empty, borderColor: theme.surface, borderWidth: 2 },
      splitLine: { show: false },
      yearLabel: { show: false },
      monthLabel: { nameMap: MONTHS, color: theme.ink2, fontSize: 11 },
      dayLabel: { firstDay: 1, nameMap: [__('Paz'), __('Pzt'), __('Sal'), __('Çar'), __('Per'), __('Cum'), __('Cmt')], color: theme.ink2, fontSize: 10 },
    },
    visualMap: scale(theme, model, max, { bottom: 0 }),
    series: [{ type: 'heatmap', coordinateSystem: 'calendar', data: shown }],
    tooltip: { trigger: 'item', formatter: (p) => tip(model.labels[p.data.i], [row(p.color, s.name || __('Değer'), textAt(model, s, p.data.i))]) },
  }
}

function gauge({ model, theme }) {
  const [s] = model.series
  const max = model.max ?? model.target
  const value = s.values[0]
  return {
    series: [
      {
        type: 'gauge',
        min: 0,
        max: Math.max(max, value),
        startAngle: 200,
        endAngle: -20,
        center: ['50%', '62%'],
        radius: '100%',
        progress: { show: true, width: 16, roundCap: true, itemStyle: { color: theme.series[0] } },
        axisLine: { roundCap: true, lineStyle: { width: 16, color: [[1, theme.empty]] } },
        pointer: { show: false },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: { show: false },
        title: { offsetCenter: [0, '26%'], color: theme.ink2, fontSize: 12 },
        detail: { offsetCenter: [0, '-4%'], fontSize: 26, fontWeight: 600, color: theme.ink, formatter: () => textAt(model, s, 0) },
        data: [{ value, name: `${percent(value, max)} · ${model.targetLabel} ${formatValue(max, model)}` }],
      },
    ],
    tooltip: { trigger: 'item', formatter: () => tip(model.labels[0], [row(theme.series[0], s.name || __('Değer'), textAt(model, s, 0)), row('', model.targetLabel, formatValue(max, model), percent(value, max))]) },
  }
}

function scatter(ctx) {
  const { model, theme } = ctx
  // Üst üste binen noktalarda en çok üç renk ayırt edilebilir; kalan gruplar gri çizilir.
  const names = [...new Set(model.points.map((p) => p.group || ''))]
  const shown = names.length > 3 ? names.slice(0, 2) : names
  const sets = [...shown.map((name, i) => ({ name, color: colorOf(theme, i), points: model.points.filter((p) => (p.group || '') === name) })), ...(names.length > 3 ? [{ name: __('Diğer ({count})', { count: names.length - 2 }), color: theme.neutral, points: model.points.filter((p) => !shown.includes(p.group || '')) }] : [])]
  const axis = (name) => ({
    type: 'value',
    scale: true,
    name,
    nameLocation: 'middle',
    nameGap: 26,
    nameTextStyle: { color: theme.ink2, fontSize: 11 },
    axisLabel: axisLabel(theme, { formatter: (v) => shortValue(v, model) }),
    splitLine: { lineStyle: { color: theme.line } },
    axisLine: { show: false },
  })
  return {
    ...(names.length > 1 ? { legend: { ...legend(ctx), data: sets.map((x) => x.name) } } : {}),
    grid: { left: 24, right: 16, top: names.length > 1 ? 34 : 12, bottom: 24, outerBoundsMode: 'same', outerBoundsContain: 'all' },
    xAxis: axis(model.axes.x || ''),
    yAxis: { ...axis(model.axes.y || ''), nameGap: 40 },
    series: sets.map((x) => ({
      name: x.name,
      type: 'scatter',
      symbolSize: 10,
      itemStyle: { color: x.color, opacity: 0.8, borderColor: theme.surface, borderWidth: 1 },
      data: x.points.map((p) => ({ value: [p.x, p.y], label: undefined, title: p.label, ...linked(p.href) })),
    })),
    tooltip: { trigger: 'item', formatter: (p) => tip(p.data.title || p.seriesName, [row(p.color, model.axes.x || 'X', formatValue(p.value[0], model)), row('', model.axes.y || 'Y', formatValue(p.value[1], model))]) },
  }
}

function boxplot(ctx) {
  const { model, theme } = ctx
  const base = cartesian({ ...ctx, type: 'column', view: { width: ctx.view.width }, model: { ...model, series: [{ name: '', values: model.boxes.map((b) => b.values[4]), texts: [], hrefs: [] }] } })
  const names = [__('En düşük'), __('Alt çeyrek'), __('Ortanca'), __('Üst çeyrek'), __('En yüksek')]
  return {
    ...base,
    series: [{ type: 'boxplot', boxWidth: [12, 44], itemStyle: { color: `${theme.series[0]}33`, borderColor: theme.series[0], borderWidth: 1.5 }, data: model.boxes.map((b) => ({ value: b.values, ...linked(b.href) })) }],
    tooltip: { trigger: 'item', formatter: (p) => tip(model.labels[p.dataIndex], [...model.boxes[p.dataIndex].values.map((v, i) => row('', names[i], formatValue(v, model))).toReversed(), row('', __('Kayıt'), String(model.boxes[p.dataIndex].count ?? ''))]) },
  }
}

const DRAW = { waterfall, pareto, donut: round, pie: round, rose: round, funnel, treemap, sunburst, sankey, radar, heatmap, calendar, gauge, scatter, boxplot }
