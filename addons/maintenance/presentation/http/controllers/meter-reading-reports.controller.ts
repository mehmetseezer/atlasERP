/** Bakım · Sayaç okumaları: dışa aktarma (üreten: atlas make:entity). */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportMeterReadings,
  ListMeters,
  type MeterReadingDto,
} from '../../../contracts/index.ts'

const PREFIX = 'meter-readings'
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
  const [meter] = await Promise.all([
    readable(async () =>
      (await ctx.queries.ask(ListMeters, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
    ),
  ])
  return {
    meterId: meter,
    replaced: YES_NO,
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: MeterReadingDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('Sayaç'), listed: true, text: (d) => labelOf(o.meterId, d.meterId) },
  { label: __('Okuma tarihi'), listed: true, text: (d) => dmy(d.readOn) },
  { label: __('Gösterge'), listed: true, digits: 0, text: (d) => d.value },
  { label: __('Sayaç değişti ya da sıfırlandı'), listed: true, text: (d) => labelOf(o.replaced, String(d.replaced)) },
  { label: __('Toplam çalışma'), listed: true, digits: 0, text: (d) => d.totalAfter ?? '' },
  { label: __('Not'), listed: true, text: (d) => d.note },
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
const recordRows = (columns: readonly Column[], records: readonly MeterReadingDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportMeterReadings, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
