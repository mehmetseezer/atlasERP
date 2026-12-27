/** Bakım · Bakım iş emirleri: dışa aktarma ve rapor ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { localDate, reportCharts, respond, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportWorkOrders,
  ExportWorkOrderReport,
  WorkOrderReports,
  RunWorkOrderReport,
  ListEquipmentList,
  ListFailureCodes,
  ListTeams,
  ListChecklists,
  ListPlans,
  ListWorkOrders,
  ListWorkOrderLinkChoices,
  WorkOrderMachine,
  WorkOrderTypeOptions,
  WorkOrderPriorityOptions,
  type WorkOrderDto,
  type WorkOrderReportDto,
  type WorkOrderReportId,
  type WorkOrderReportInput,
} from '../../../contracts/index.ts'
import { moment } from '../outside.ts'

const PREFIX = 'work-orders'
interface Option {
  readonly value: string
  readonly label: string
}
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
const labelOf = (options: readonly Option[], value: string | null) =>
  value ? (options.find((x) => x.value === value)?.label ?? __('Listede olmayan kayıt')) : ''
const YES_NO: readonly Option[] = translated([{ value: 'true', label: 'Evet' }, { value: 'false', label: 'Hayır' }])

/** Bağlı kaydı görme izni olmayan kullanıcıda liste boş kalır; ekran yine açılır. */
async function readable(load: () => Promise<Option[]>): Promise<Option[]> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}

/** Seçenekli alanların etiketleri */
async function optionsOf(ctx: HttpRequestContext) {
  const [equipment, failureCode, team, baseUser, checklist, plan, workOrder] = await Promise.all([
    readable(async () =>
      (await ctx.queries.ask(ListEquipmentList, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
    readable(async () =>
      (await ctx.queries.ask(ListFailureCodes, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
    readable(async () =>
      (await ctx.queries.ask(ListTeams, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
    readable(() => ctx.queries.ask(ListWorkOrderLinkChoices, { source: 'baseUser' })),
    readable(async () =>
      (await ctx.queries.ask(ListChecklists, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
    readable(async () =>
      (await ctx.queries.ask(ListPlans, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
    ),
    readable(async () =>
      (await ctx.queries.ask(ListWorkOrders, {})).map((d) => ({ value: d.id, label: [d.number, d.subject].filter(Boolean).join(' · ') || d.id }))
    ),
  ])
  return {
    equipmentId: equipment,
    type: WorkOrderTypeOptions,
    priority: WorkOrderPriorityOptions,
    failureCodeId: failureCode,
    teamId: team,
    technicianId: baseUser,
    checklistId: checklist,
    stopsEquipment: YES_NO,
    planId: plan,
    sourceId: workOrder,
    status: WorkOrderMachine.states.map((s): Option => ({ value: s.id, label: s.label })),
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: WorkOrderDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('İş emri no'), listed: true, text: (d) => d.number },
  { label: __('Konu'), listed: true, text: (d) => d.subject },
  { label: __('Ekipman'), listed: true, text: (d) => labelOf(o.equipmentId, d.equipmentId) },
  { label: __('Tür'), listed: true, text: (d) => labelOf(o.type, d.type) },
  { label: __('Öncelik'), listed: true, text: (d) => labelOf(o.priority, d.priority) },
  { label: __('Arıza kodu'), listed: true, text: (d) => labelOf(o.failureCodeId, d.failureCodeId) },
  { label: __('Ekip'), listed: false, text: (d) => labelOf(o.teamId, d.teamId) },
  { label: __('Teknisyen'), listed: false, text: (d) => labelOf(o.technicianId, d.technicianId) },
  { label: __('Planlanan başlangıç'), listed: false, text: (d) => dmy(d.plannedStart) },
  { label: __('Planlanan bitiş'), listed: false, text: (d) => dmy(d.plannedEnd) },
  { label: __('Tahmini süre (dk)'), listed: false, digits: 0, text: (d) => String(d.estimatedMinutes ?? '') },
  { label: __('Kontrol listesi'), listed: false, text: (d) => labelOf(o.checklistId, d.checklistId) },
  { label: __('Ekipman durur'), listed: false, text: (d) => labelOf(o.stopsEquipment, String(d.stopsEquipment)) },
  { label: __('Yapılacak iş'), listed: false, text: (d) => d.description },
  { label: __('Bakım planı'), listed: false, text: (d) => labelOf(o.planId, d.planId) },
  { label: __('Hedef tarih'), listed: false, text: (d) => dmy(d.dueOn) },
  { label: __('Kaynak iş emri'), listed: false, text: (d) => labelOf(o.sourceId, d.sourceId) },
  { label: __('Gerçekleşen başlangıç'), listed: false, text: (d) => moment(d.actualStart) },
  { label: __('Gerçekleşen bitiş'), listed: false, text: (d) => moment(d.actualEnd) },
  { label: __('Duruş (dk)'), listed: false, digits: 0, text: (d) => String(d.downtimeMinutes ?? '') },
  { label: __('İşçilik (dk)'), listed: false, digits: 0, text: (d) => String(d.laborMinutes ?? '') },
  { label: __('İşçilik maliyeti'), listed: false, digits: 2, text: (d) => d.laborCost ?? '' },
  { label: __('Parça maliyeti'), listed: false, digits: 2, text: (d) => d.partsCost ?? '' },
  { label: __('Kök neden'), listed: false, text: (d) => d.rootCause },
  { label: __('Yapılan iş'), listed: false, text: (d) => d.resolution },
  { label: __('Durum'), listed: true, text: (d) => labelOf(o.status, d.status) },
]

const csvNumber = (v: string) => v.replace('.', ',')
function download(name: string, header: readonly string[], rows: ReadonlyArray<readonly string[]>): HttpResponse {
  return {
    kind: 'download',
    filename: `${name}-${localDate(new Date())}.csv`,
    contentType: 'text/csv; charset=utf-8',
    body: toCsv(header, rows),
  }
}
const recordRows = (columns: readonly Column[], records: readonly WorkOrderDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportWorkOrders, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}

const num = (v: string, digits: number) =>
  v === '' ? '' : Number(v).toLocaleString('tr-TR', { minimumFractionDigits: digits, maximumFractionDigits: 4 })
const TOTAL_DIGITS: Readonly<Record<string, number>> = { downtimeMinutes: 0, laborMinutes: 0, laborCost: 2, partsCost: 2 }
const reportOf = (id: WorkOrderReportId) => WorkOrderReports.find((r) => r.id === id)!

/** Adres satırındaki ölçütler; bilinmeyen değer yok sayılır. */
function criteria(ctx: HttpRequestContext, id: WorkOrderReportId): WorkOrderReportInput {
  const text = (k: string) => (typeof ctx.query[k] === 'string' ? ctx.query[k].slice(0, 200) : '')
  const date = (k: string) => (/^\d{4}-\d{2}-\d{2}$/.test(text(k)) ? text(k) : '')
  const report = reportOf(id)
  const group = report.groups.some((g) => g.name === text('group')) ? text('group') : ''
  const split = group && text('split') !== group && report.groups.some((g) => g.name === text('split')) ? text('split') : ''
  const filters = Object.fromEntries(report.filters.map((f): [string, string] => [f.name, text(`f_${f.name}`)]).filter(([, v]) => v))
  return { report: id, ...(date('from') ? { from: date('from') } : {}), ...(date('to') ? { to: date('to') } : {}), ...(group ? { group } : {}), ...(split ? { split } : {}), filters }
}

/** Gruplanan değerin ekrandaki adı */
function groupLabel(options: Options, group: string, key: string): string {
  if (!key) return __('Belirtilmemiş')
  if (group === 'month') return key.split('-').reverse().join('.')
  const list = (options as Readonly<Record<string, readonly Option[]>>)[group]
  return list ? labelOf(list, key) : key
}

/** Grupları etiketler ve sıralar: ay eskiden yeniye, öbürleri büyükten küçüğe. */
function groupsOf(input: WorkOrderReportInput, data: WorkOrderReportDto, options: Options) {
  const first = reportOf(input.report).totals[0]?.name
  const size = (g: WorkOrderReportDto['groups'][number]) => (first ? Number(g.totals[first]) : g.count)
  return data.groups
    .map((g) => ({ ...g, label: groupLabel(options, input.group ?? '', g.key), size: size(g) }))
    .sort((a, b) => (input.group === 'month' ? a.key.localeCompare(b.key) : b.size - a.size || a.label.localeCompare(b.label, 'tr')))
}

export const report = (id: WorkOrderReportId) => async (ctx: HttpRequestContext): Promise<HttpResponse> => {
  const input = criteria(ctx, id)
  const meta = reportOf(id)
  const [data, options, canExport] = await Promise.all([ctx.queries.ask(RunWorkOrderReport, input), optionsOf(ctx), ctx.can('maintenance.work-order.export')])
  const totalText = (name: string, v: string) => num(v, TOTAL_DIGITS[name] ?? 0)
  const columns = columnsOf(options).filter((x) => x.listed)
  const groups = groupsOf(input, data, options)
  const groupName = meta.groups.find((g) => g.name === input.group)?.label ?? ''
  const lists: Readonly<Record<string, readonly Option[]>> = options
  const query = new URLSearchParams(Object.entries(ctx.query).filter((x): x is [string, string] => typeof x[1] === 'string' && x[1] !== ''))
  const href = (name: string) => (query.size ? `${ctx.url(name)}?${query}` : ctx.url(name))
  return respond.view('maintenance::work-orders/report', {
    title: meta.label,
    tabs: [
      { label: __('Bakım iş emirleri'), href: ctx.url(`${PREFIX}.index`) },
      ...WorkOrderReports.map((r) => ({ label: r.label, href: ctx.url(`${PREFIX}.report-${r.id}`), active: r.id === id })),
    ],
    count: data.total.count,
    dateLabel: meta.date,
    values: { from: input.from ?? '', to: input.to ?? '', group: input.group ?? '', split: input.split ?? '' },
    filters: meta.filters.map((f) => ({ name: `f_${f.name}`, label: f.label, value: input.filters?.[f.name] ?? '', options: lists[f.name] ?? [] })),
    groups: meta.groups.map((g) => ({ value: g.name, label: g.label })),
    totals: meta.totals.map((t) => ({ label: t.label, value: totalText(t.name, data.total.totals[t.name] ?? '0') })),
    charts: reportCharts({ report: meta, input, data, digits: TOTAL_DIGITS, label: (group, key) => groupLabel(options, group, key), query, action: ctx.url(`${PREFIX}.report-${id}`) }),
    heads: input.group
      ? [{ label: groupName, num: false }, { label: __('Kayıt'), num: true }, ...meta.totals.map((t) => ({ label: t.label, num: true }))]
      : columns.map((x) => ({ label: x.label, num: x.digits !== undefined })),
    rows: input.group
      ? groups.map((g) => ({ href: '', cells: [g.label, String(g.count), ...meta.totals.map((t) => totalText(t.name, g.totals[t.name] ?? '0'))] }))
      : data.records.map((d) => ({
          href: ctx.url(`${PREFIX}.show`, { id: d.id }),
          cells: columns.map((x) => (x.digits === undefined ? x.text(d) : num(x.text(d), x.digits))),
        })),
    links: { action: ctx.url(`${PREFIX}.report-${id}`), export: canExport ? href(`${PREFIX}.report-${id}-export`) : '' },
  })
}

/** Ekrandaki raporun aynı ölçütlerle CSV hâli */
export const exportReport = (id: WorkOrderReportId) => async (ctx: HttpRequestContext): Promise<HttpResponse> => {
  const input = criteria(ctx, id)
  const [data, options] = await Promise.all([ctx.queries.ask(ExportWorkOrderReport, input), optionsOf(ctx)])
  if (input.group) {
    const { groups, totals } = reportOf(id)
    return download(
      `work-orders-${id}`,
      [groups.find((g) => g.name === input.group)?.label ?? '', __('Kayıt'), ...totals.map((t) => t.label)],
      groupsOf(input, data, options).map((g) => [g.label, String(g.count), ...totals.map((t) => csvNumber(g.totals[t.name] ?? '0'))])
    )
  }
  const columns = columnsOf(options)
  return download(`work-orders-${id}`, columns.map((x) => x.label), recordRows(columns, data.records))
}
