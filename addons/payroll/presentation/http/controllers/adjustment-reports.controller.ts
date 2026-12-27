/** Bordro · Değişken girişler: dışa aktarma (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportAdjustments,
  ListPeriods,
  ListItems,
  ListAdjustmentLinkChoices,
  type AdjustmentDto,
} from '../../../contracts/index.ts'

const PREFIX = 'adjustments'
interface Option {
  readonly value: string
  readonly label: string
}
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
  const [period, hrEmployee, item] = await Promise.all([
    readable(async () =>
      (await ctx.queries.ask(ListPeriods, {})).map((d) => ({ value: d.id, label: d.number || d.id }))
    ),
    readable(() => ctx.queries.ask(ListAdjustmentLinkChoices, { source: 'hrEmployee' })),
    readable(async () =>
      (await ctx.queries.ask(ListItems, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
  ])
  return {
    periodId: period,
    employeeId: hrEmployee,
    itemId: item,
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: AdjustmentDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('Dönem'), listed: true, text: (d) => labelOf(o.periodId, d.periodId) },
  { label: __('Personel'), listed: true, text: (d) => labelOf(o.employeeId, d.employeeId) },
  { label: __('Ödeme ya da kesinti türü'), listed: true, text: (d) => labelOf(o.itemId, d.itemId) },
  { label: __('Tutar (TL)'), listed: true, digits: 2, text: (d) => d.amount },
  { label: __('Açıklama'), listed: true, text: (d) => d.note },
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
const recordRows = (columns: readonly Column[], records: readonly AdjustmentDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportAdjustments, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
