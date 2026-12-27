/** Üretim · İş merkezleri: dışa aktarma (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportWorkcenters,
  ListWorkcenterLinkChoices,
  WorkcenterMachine,
  WorkcenterWorkWeekOptions,
  type WorkcenterDto,
} from '../../../contracts/index.ts'

const PREFIX = 'workcenters'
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
  const [contactsPartner] = await Promise.all([
    readable(() => ctx.queries.ask(ListWorkcenterLinkChoices, { source: 'contactsPartner' })),
  ])
  return {
    workWeek: WorkcenterWorkWeekOptions,
    supplierId: contactsPartner,
    status: WorkcenterMachine.states.map((s): Option => ({ value: s.id, label: s.label })),
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: WorkcenterDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('Kod'), listed: true, text: (d) => d.code },
  { label: __('Ad'), listed: true, text: (d) => d.name },
  { label: __('Günlük kapasite (saat)'), listed: true, digits: 0, text: (d) => d.capacityHours },
  { label: __('Verimlilik (%)'), listed: true, digits: 0, text: (d) => d.efficiency },
  { label: __('Saat maliyeti'), listed: true, digits: 2, text: (d) => d.costPerHour },
  { label: __('Çalışma haftası'), listed: true, text: (d) => labelOf(o.workWeek, d.workWeek) },
  { label: __('Fasoncu'), listed: false, text: (d) => labelOf(o.supplierId, d.supplierId) },
  { label: __('Fason süresi (gün)'), listed: false, digits: 0, text: (d) => String(d.leadDays ?? '') },
  { label: __('Arıza nedeni'), listed: false, text: (d) => d.downReason },
  { label: __('Notlar'), listed: false, text: (d) => d.notes },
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
const recordRows = (columns: readonly Column[], records: readonly WorkcenterDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportWorkcenters, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
