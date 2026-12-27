/** Kalite · DÖF kayıtları: dışa aktarma ve rapor ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { localDate, reportCharts, respond, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportCapas,
  ExportCapaReport,
  CapaReports,
  RunCapaReport,
  ListCapaLinkChoices,
  CapaMachine,
  CapaTypeOptions,
  CapaAnalysisMethodOptions,
  CapaEffectiveOptions,
  type CapaDto,
  type CapaReportDto,
  type CapaReportId,
  type CapaReportInput,
} from '../../../contracts/index.ts'

const PREFIX = 'capas'
interface Option {
  readonly value: string
  readonly label: string
}
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
const labelOf = (options: readonly Option[], value: string | null) =>
  value ? (options.find((x) => x.value === value)?.label ?? __('Listede olmayan kayıt')) : ''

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
  const [baseUser] = await Promise.all([
    readable(() => ctx.queries.ask(ListCapaLinkChoices, { source: 'baseUser' })),
  ])
  return {
    type: CapaTypeOptions,
    ownerId: baseUser,
    analysisMethod: CapaAnalysisMethodOptions,
    effective: CapaEffectiveOptions,
    status: CapaMachine.states.map((s): Option => ({ value: s.id, label: s.label })),
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: CapaDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('DÖF no'), listed: true, text: (d) => d.number },
  { label: __('Konu'), listed: true, text: (d) => d.subject },
  { label: __('Tür'), listed: true, text: (d) => labelOf(o.type, d.type) },
  { label: __('Sorumlu'), listed: true, text: (d) => labelOf(o.ownerId, d.ownerId) },
  { label: __('Termin'), listed: true, text: (d) => dmy(d.dueOn) },
  { label: __('Problem'), listed: false, text: (d) => d.problem },
  { label: __('Analiz yöntemi'), listed: true, text: (d) => labelOf(o.analysisMethod, d.analysisMethod) },
  { label: __('1. neden'), listed: false, text: (d) => d.why1 },
  { label: __('2. neden'), listed: false, text: (d) => d.why2 },
  { label: __('3. neden'), listed: false, text: (d) => d.why3 },
  { label: __('4. neden'), listed: false, text: (d) => d.why4 },
  { label: __('5. neden'), listed: false, text: (d) => d.why5 },
  { label: __('İnsan'), listed: false, text: (d) => d.causePeople },
  { label: __('Yöntem'), listed: false, text: (d) => d.causeMethod },
  { label: __('Makine'), listed: false, text: (d) => d.causeMachine },
  { label: __('Malzeme'), listed: false, text: (d) => d.causeMaterial },
  { label: __('Ölçüm'), listed: false, text: (d) => d.causeMeasurement },
  { label: __('Ortam'), listed: false, text: (d) => d.causeEnvironment },
  { label: __('Kök neden'), listed: false, text: (d) => d.rootCause },
  { label: __('Etkinlik kontrol tarihi'), listed: false, text: (d) => dmy(d.checkOn) },
  { label: __('Etkinlik'), listed: false, text: (d) => labelOf(o.effective, d.effective) },
  { label: __('Etkinlik değerlendirmesi'), listed: false, text: (d) => d.checkNote },
  { label: __('Kapanış tarihi'), listed: false, text: (d) => dmy(d.closedOn) },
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
const recordRows = (columns: readonly Column[], records: readonly CapaDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportCapas, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}

const num = (v: string, digits: number) =>
  v === '' ? '' : Number(v).toLocaleString('tr-TR', { minimumFractionDigits: digits, maximumFractionDigits: 4 })
const TOTAL_DIGITS: Readonly<Record<string, number>> = {  }
const reportOf = (id: CapaReportId) => CapaReports.find((r) => r.id === id)!

/** Adres satırındaki ölçütler; bilinmeyen değer yok sayılır. */
function criteria(ctx: HttpRequestContext, id: CapaReportId): CapaReportInput {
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
function groupsOf(input: CapaReportInput, data: CapaReportDto, options: Options) {
  const first = reportOf(input.report).totals[0]?.name
  const size = (g: CapaReportDto['groups'][number]) => (first ? Number(g.totals[first]) : g.count)
  return data.groups
    .map((g) => ({ ...g, label: groupLabel(options, input.group ?? '', g.key), size: size(g) }))
    .sort((a, b) => (input.group === 'month' ? a.key.localeCompare(b.key) : b.size - a.size || a.label.localeCompare(b.label, 'tr')))
}

export const report = (id: CapaReportId) => async (ctx: HttpRequestContext): Promise<HttpResponse> => {
  const input = criteria(ctx, id)
  const meta = reportOf(id)
  const [data, options, canExport] = await Promise.all([ctx.queries.ask(RunCapaReport, input), optionsOf(ctx), ctx.can('quality.capa.export')])
  const totalText = (name: string, v: string) => num(v, TOTAL_DIGITS[name] ?? 0)
  const columns = columnsOf(options).filter((x) => x.listed)
  const groups = groupsOf(input, data, options)
  const groupName = meta.groups.find((g) => g.name === input.group)?.label ?? ''
  const lists: Readonly<Record<string, readonly Option[]>> = options
  const query = new URLSearchParams(Object.entries(ctx.query).filter((x): x is [string, string] => typeof x[1] === 'string' && x[1] !== ''))
  const href = (name: string) => (query.size ? `${ctx.url(name)}?${query}` : ctx.url(name))
  return respond.view('quality::capas/report', {
    title: meta.label,
    tabs: [
      { label: __('DÖF kayıtları'), href: ctx.url(`${PREFIX}.index`) },
      ...CapaReports.map((r) => ({ label: r.label, href: ctx.url(`${PREFIX}.report-${r.id}`), active: r.id === id })),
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
export const exportReport = (id: CapaReportId) => async (ctx: HttpRequestContext): Promise<HttpResponse> => {
  const input = criteria(ctx, id)
  const [data, options] = await Promise.all([ctx.queries.ask(ExportCapaReport, input), optionsOf(ctx)])
  if (input.group) {
    const { groups, totals } = reportOf(id)
    return download(
      `capas-${id}`,
      [groups.find((g) => g.name === input.group)?.label ?? '', __('Kayıt'), ...totals.map((t) => t.label)],
      groupsOf(input, data, options).map((g) => [g.label, String(g.count), ...totals.map((t) => csvNumber(g.totals[t.name] ?? '0'))])
    )
  }
  const columns = columnsOf(options)
  return download(`capas-${id}`, columns.map((x) => x.label), recordRows(columns, data.records))
}
