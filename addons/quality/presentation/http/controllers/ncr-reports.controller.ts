/** Kalite · Uygunsuzluklar: dışa aktarma ve rapor ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { localDate, reportCharts, respond, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportNcrs,
  ExportNcrReport,
  NcrReports,
  RunNcrReport,
  ListNcrTypes,
  ListCapas,
  ListInspections,
  ListNcrLinkChoices,
  NcrMachine,
  NcrSourceTypeOptions,
  NcrSeverityOptions,
  NcrDispositionOptions,
  type NcrDto,
  type NcrReportDto,
  type NcrReportId,
  type NcrReportInput,
} from '../../../contracts/index.ts'

const PREFIX = 'ncrs'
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
  const [ncrType, productVariant, contactsPartner, baseUser, capa, inspection] = await Promise.all([
    readable(async () =>
      (await ctx.queries.ask(ListNcrTypes, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
    readable(() => ctx.queries.ask(ListNcrLinkChoices, { source: 'productVariant' })),
    readable(() => ctx.queries.ask(ListNcrLinkChoices, { source: 'contactsPartner' })),
    readable(() => ctx.queries.ask(ListNcrLinkChoices, { source: 'baseUser' })),
    readable(async () =>
      (await ctx.queries.ask(ListCapas, {})).map((d) => ({ value: d.id, label: d.number || d.id }))
    ),
    readable(async () =>
      (await ctx.queries.ask(ListInspections, {})).map((d) => ({ value: d.id, label: d.number || d.id }))
    ),
  ])
  return {
    sourceType: NcrSourceTypeOptions,
    typeId: ncrType,
    severity: NcrSeverityOptions,
    variantId: productVariant,
    supplierId: contactsPartner,
    customerId: contactsPartner,
    responsibleId: baseUser,
    capaId: capa,
    inspectionId: inspection,
    held: YES_NO,
    disposition: NcrDispositionOptions,
    status: NcrMachine.states.map((s): Option => ({ value: s.id, label: s.label })),
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: NcrDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('Uygunsuzluk no'), listed: true, text: (d) => d.number },
  { label: __('Konu'), listed: true, text: (d) => d.subject },
  { label: __('Kaynak'), listed: true, text: (d) => labelOf(o.sourceType, d.sourceType) },
  { label: __('Kaynak belge'), listed: true, text: (d) => d.sourceRef },
  { label: __('Uygunsuzluk türü'), listed: true, text: (d) => labelOf(o.typeId, d.typeId) },
  { label: __('Önem'), listed: true, text: (d) => labelOf(o.severity, d.severity) },
  { label: __('Ürün'), listed: false, text: (d) => labelOf(o.variantId, d.variantId) },
  { label: __('Lot no'), listed: false, text: (d) => d.lotNo },
  { label: __('Miktar'), listed: false, digits: 0, text: (d) => d.qty ?? '' },
  { label: __('Tedarikçi'), listed: false, text: (d) => labelOf(o.supplierId, d.supplierId) },
  { label: __('Müşteri'), listed: false, text: (d) => labelOf(o.customerId, d.customerId) },
  { label: __('Sorumlu'), listed: false, text: (d) => labelOf(o.responsibleId, d.responsibleId) },
  { label: __('DÖF'), listed: false, text: (d) => labelOf(o.capaId, d.capaId) },
  { label: __('Açıklama'), listed: false, text: (d) => d.description },
  { label: __('Muayene'), listed: false, text: (d) => labelOf(o.inspectionId, d.inspectionId) },
  { label: __('Depo'), listed: false, text: (d) => d.warehouseId },
  { label: __('Karantinada'), listed: false, text: (d) => labelOf(o.held, String(d.held)) },
  { label: __('Seri numaraları'), listed: false, text: (d) => d.serials },
  { label: __('Karar'), listed: false, text: (d) => labelOf(o.disposition, d.disposition) },
  { label: __('Karar notu'), listed: false, text: (d) => d.dispositionNote },
  { label: __('Maliyet'), listed: false, digits: 2, text: (d) => d.cost ?? '' },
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
const recordRows = (columns: readonly Column[], records: readonly NcrDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportNcrs, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}

const num = (v: string, digits: number) =>
  v === '' ? '' : Number(v).toLocaleString('tr-TR', { minimumFractionDigits: digits, maximumFractionDigits: 4 })
const TOTAL_DIGITS: Readonly<Record<string, number>> = { qty: 0, cost: 2 }
const reportOf = (id: NcrReportId) => NcrReports.find((r) => r.id === id)!

/** Adres satırındaki ölçütler; bilinmeyen değer yok sayılır. */
function criteria(ctx: HttpRequestContext, id: NcrReportId): NcrReportInput {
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
function groupsOf(input: NcrReportInput, data: NcrReportDto, options: Options) {
  const first = reportOf(input.report).totals[0]?.name
  const size = (g: NcrReportDto['groups'][number]) => (first ? Number(g.totals[first]) : g.count)
  return data.groups
    .map((g) => ({ ...g, label: groupLabel(options, input.group ?? '', g.key), size: size(g) }))
    .sort((a, b) => (input.group === 'month' ? a.key.localeCompare(b.key) : b.size - a.size || a.label.localeCompare(b.label, 'tr')))
}

export const report = (id: NcrReportId) => async (ctx: HttpRequestContext): Promise<HttpResponse> => {
  const input = criteria(ctx, id)
  const meta = reportOf(id)
  const [data, options, canExport] = await Promise.all([ctx.queries.ask(RunNcrReport, input), optionsOf(ctx), ctx.can('quality.ncr.export')])
  const totalText = (name: string, v: string) => num(v, TOTAL_DIGITS[name] ?? 0)
  const columns = columnsOf(options).filter((x) => x.listed)
  const groups = groupsOf(input, data, options)
  const groupName = meta.groups.find((g) => g.name === input.group)?.label ?? ''
  const lists: Readonly<Record<string, readonly Option[]>> = options
  const query = new URLSearchParams(Object.entries(ctx.query).filter((x): x is [string, string] => typeof x[1] === 'string' && x[1] !== ''))
  const href = (name: string) => (query.size ? `${ctx.url(name)}?${query}` : ctx.url(name))
  return respond.view('quality::ncrs/report', {
    title: meta.label,
    tabs: [
      { label: __('Uygunsuzluklar'), href: ctx.url(`${PREFIX}.index`) },
      ...NcrReports.map((r) => ({ label: r.label, href: ctx.url(`${PREFIX}.report-${r.id}`), active: r.id === id })),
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
export const exportReport = (id: NcrReportId) => async (ctx: HttpRequestContext): Promise<HttpResponse> => {
  const input = criteria(ctx, id)
  const [data, options] = await Promise.all([ctx.queries.ask(ExportNcrReport, input), optionsOf(ctx)])
  if (input.group) {
    const { groups, totals } = reportOf(id)
    return download(
      `ncrs-${id}`,
      [groups.find((g) => g.name === input.group)?.label ?? '', __('Kayıt'), ...totals.map((t) => t.label)],
      groupsOf(input, data, options).map((g) => [g.label, String(g.count), ...totals.map((t) => csvNumber(g.totals[t.name] ?? '0'))])
    )
  }
  const columns = columnsOf(options)
  return download(`ncrs-${id}`, columns.map((x) => x.label), recordRows(columns, data.records))
}
