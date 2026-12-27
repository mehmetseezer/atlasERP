/** Kalite · Ölçüm aletleri: dışa aktarma (üreten: atlas make:entity). */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportInstruments,
  ListInstrumentLinkChoices,
  type InstrumentDto,
} from '../../../contracts/index.ts'

const PREFIX = 'instruments'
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
  const [baseUser] = await Promise.all([
    readable(() => ctx.queries.ask(ListInstrumentLinkChoices, { source: 'baseUser' })),
  ])
  return {
    responsibleId: baseUser,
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
  readonly text: (d: InstrumentDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('Kod'), listed: true, text: (d) => d.code },
  { label: __('Ad'), listed: true, text: (d) => d.name },
  { label: __('Seri no'), listed: true, text: (d) => d.serialNo },
  { label: __('Yeri'), listed: true, text: (d) => d.location },
  { label: __('Kalibrasyon aralığı (gün)'), listed: true, digits: 0, text: (d) => String(d.intervalDays ?? '') },
  { label: __('Son kalibrasyon'), listed: true, text: (d) => dmy(d.calibratedOn) },
  { label: __('Sertifika no'), listed: false, text: (d) => d.certificateNo },
  { label: __('Sonraki kalibrasyon'), listed: false, text: (d) => dmy(d.nextDueOn) },
  { label: __('Sorumlu'), listed: false, text: (d) => labelOf(o.responsibleId, d.responsibleId) },
  { label: __('Etkin'), listed: false, text: (d) => labelOf(o.active, String(d.active)) },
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
const recordRows = (columns: readonly Column[], records: readonly InstrumentDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportInstruments, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
