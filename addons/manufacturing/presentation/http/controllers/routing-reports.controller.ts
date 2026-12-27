/** Üretim · Rotalar: dışa aktarma (üreten: atlas make:entity). */
import { __, translated } from '@atlas/kernel'
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportRoutings,
  type RoutingDto,
} from '../../../contracts/index.ts'

const PREFIX = 'routings'
interface Option {
  readonly value: string
  readonly label: string
}
const labelOf = (options: readonly Option[], value: string | null) =>
  value ? (options.find((x) => x.value === value)?.label ?? __('Listede olmayan kayıt')) : ''
const YES_NO: readonly Option[] = translated([{ value: 'true', label: 'Evet' }, { value: 'false', label: 'Hayır' }])

/** Seçenekli alanların etiketleri */
async function optionsOf(_ctx: HttpRequestContext) {
  return {
    active: YES_NO,
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: RoutingDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('Kod'), listed: true, text: (d) => d.code },
  { label: __('Ad'), listed: true, text: (d) => d.name },
  { label: __('Etkin'), listed: true, text: (d) => labelOf(o.active, String(d.active)) },
  { label: __('Notlar'), listed: false, text: (d) => d.notes },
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
const recordRows = (columns: readonly Column[], records: readonly RoutingDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportRoutings, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
