/**
 * Atlas ERP — Universal Core Gantt Timeline Matrix Builder
 * Generates CRM-grade calendar columns, vertical Today marker, grouped rows,
 * and progress-filled Gantt bars for `atlas::components/gantt_timeline`.
 */

export interface CoreGanttItemInput {
  id: number | string
  title: string
  subtitle?: string
  href?: string
  groupKey: string
  groupLabel: string
  groupDotHex: string
  startDate?: string | null
  endDate?: string | null
  progressPercent?: number
  barLabel?: string
  barColor?: string
  ownerName?: string
  isOverdue?: boolean
  tooltip?: string
}

export interface CoreGanttColumn {
  label: string
  subLabel: string
  isToday: boolean
  isWeekend: boolean
}

export interface CoreGanttData {
  leftHeader: string
  totalItems: number
  overdueCount: number
  todayPercent: number | null
  rangeLabel: string
  columns: CoreGanttColumn[]
  groups: {
    key: string
    label: string
    dotHex: string
    summaryLabel?: string
    items: {
      id: number | string
      title: string
      subtitle: string
      dateLabel: string
      href?: string
      initials: string
      ownerName: string
      leftPercent: number
      widthPercent: number
      progressPercent: number
      barLabel: string
      barColor: string
      isOverdue: boolean
      tooltip: string
    }[]
  }[]
  emptyMessage?: string
}

const TR_MONTHS = [
  'Oca',
  'Şub',
  'Mar',
  'Nis',
  'May',
  'Haz',
  'Tem',
  'Ağu',
  'Eyl',
  'Eki',
  'Kas',
  'Ara',
]

function initialsOf(name?: string): string {
  if (!name) return '?'
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

function fmtShortDate(ms: number): string {
  const d = new Date(ms)
  return `${d.getDate()} ${TR_MONTHS[d.getMonth()]}`
}

export function buildCoreGanttData(
  items: CoreGanttItemInput[],
  options: {
    leftHeader: string
    emptyMessage?: string
    groupSummaries?: Record<string, string>
  }
): CoreGanttData {
  const now = new Date()
  const todayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const dayMs = 86_400_000

  const parsed = items.map((item, idx) => {
    const sRaw = item.startDate ? Date.parse(item.startDate) : Number.NaN
    const eRaw = item.endDate ? Date.parse(item.endDate) : Number.NaN
    const startMs = Number.isNaN(sRaw) ? todayMs + idx * 3 * dayMs : sRaw
    const endMs = Number.isNaN(eRaw) ? startMs + 14 * dayMs : Math.max(startMs + 2 * dayMs, eRaw)
    return { item, startMs, endMs }
  })

  const rawMin =
    parsed.length > 0 ? Math.min(...parsed.map((p) => p.startMs), todayMs) : todayMs - 7 * dayMs
  const rawMax =
    parsed.length > 0
      ? Math.max(...parsed.map((p) => p.endMs), todayMs + 14 * dayMs)
      : todayMs + 35 * dayMs

  // Pad range slightly so bars never hug edges
  const rangeStartMs = rawMin - 3 * dayMs
  const rangeEndMs = rawMax + 5 * dayMs
  const totalSpanMs = Math.max(14 * dayMs, rangeEndMs - rangeStartMs)
  const totalDays = Math.ceil(totalSpanMs / dayMs)

  // Build 12 to 18 clean calendar columns
  const colCount = totalDays <= 21 ? totalDays : totalDays <= 90 ? 14 : 12
  const colSpanMs = totalSpanMs / colCount
  const columns: CoreGanttColumn[] = []

  for (let i = 0; i < colCount; i++) {
    const cStart = rangeStartMs + i * colSpanMs
    const cEnd = cStart + colSpanMs
    const d = new Date(cStart)
    const isToday = todayMs >= cStart && todayMs < cEnd
    const dow = d.getDay()
    columns.push({
      label: totalDays <= 21 ? String(d.getDate()) : `${d.getDate()} ${TR_MONTHS[d.getMonth()]}`,
      subLabel: totalDays <= 21 ? TR_MONTHS[d.getMonth()] : String(d.getFullYear()),
      isToday,
      isWeekend: totalDays <= 21 && (dow === 0 || dow === 6),
    })
  }

  const todayPercent =
    todayMs >= rangeStartMs && todayMs <= rangeEndMs
      ? Number((((todayMs - rangeStartMs) / totalSpanMs) * 100).toFixed(2))
      : null

  const groupMap = new Map<
    string,
    { key: string; label: string; dotHex: string; items: CoreGanttData['groups'][number]['items'] }
  >()

  let overdueCount = 0
  for (const { item, startMs, endMs } of parsed) {
    if (item.isOverdue) overdueCount++
    if (!groupMap.has(item.groupKey)) {
      groupMap.set(item.groupKey, {
        key: item.groupKey,
        label: item.groupLabel,
        dotHex: item.groupDotHex,
        items: [],
      })
    }
    const leftPct = Math.max(0, Math.min(94, ((startMs - rangeStartMs) / totalSpanMs) * 100))
    const widthPct = Math.max(6, Math.min(100 - leftPct, ((endMs - startMs) / totalSpanMs) * 100))

    groupMap.get(item.groupKey)!.items.push({
      id: item.id,
      title: item.title,
      subtitle: item.subtitle || '',
      dateLabel: fmtShortDate(endMs),
      href: item.href,
      initials: initialsOf(item.ownerName),
      ownerName: item.ownerName || 'Atanmamış',
      leftPercent: Number(leftPct.toFixed(2)),
      widthPercent: Number(widthPct.toFixed(2)),
      progressPercent: Math.max(0, Math.min(100, Math.round(item.progressPercent || 0))),
      barLabel: item.barLabel || '',
      barColor: item.isOverdue ? '#c50f1f' : item.barColor || item.groupDotHex,
      isOverdue: Boolean(item.isOverdue),
      tooltip:
        item.tooltip ||
        `${item.title} — ${fmtShortDate(startMs)} → ${fmtShortDate(endMs)} (%${Math.round(item.progressPercent || 0)})`,
    })
  }

  const groups = Array.from(groupMap.values()).map((g) => ({
    ...g,
    summaryLabel: options.groupSummaries?.[g.key],
  }))

  return {
    leftHeader: options.leftHeader,
    totalItems: items.length,
    overdueCount,
    todayPercent,
    rangeLabel: `${fmtShortDate(rangeStartMs)} – ${fmtShortDate(rangeEndMs)}`,
    columns,
    groups,
    emptyMessage: options.emptyMessage,
  }
}
