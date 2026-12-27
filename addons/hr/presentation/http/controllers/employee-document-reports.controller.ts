/** İnsan kaynakları · Personel belgeleri: dışa aktarma (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportEmployeeDocuments,
  ListEmployees,
  ListDocumentTypes,
  ListEmployeeDocumentLinkChoices,
  type EmployeeDocumentDto,
} from '../../../contracts/index.ts'

const PREFIX = 'employee-documents'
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
  const [employee, documentType, baseUser] = await Promise.all([
    readable(async () =>
      (await ctx.queries.ask(ListEmployees, {})).map((d) => ({ value: d.id, label: [d.number, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
    readable(async () =>
      (await ctx.queries.ask(ListDocumentTypes, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
    readable(() => ctx.queries.ask(ListEmployeeDocumentLinkChoices, { source: 'baseUser' })),
  ])
  return {
    employeeId: employee,
    typeId: documentType,
    responsibleUserId: baseUser,
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: EmployeeDocumentDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('Kayıt no'), listed: true, text: (d) => d.number },
  { label: __('Personel'), listed: true, text: (d) => labelOf(o.employeeId, d.employeeId) },
  { label: __('Belge türü'), listed: true, text: (d) => labelOf(o.typeId, d.typeId) },
  { label: __('Belge no'), listed: true, text: (d) => d.documentNo },
  { label: __('Belge tarihi'), listed: true, text: (d) => dmy(d.issuedOn) },
  { label: __('Geçerlilik bitişi'), listed: true, text: (d) => dmy(d.validUntil) },
  { label: __('Takip eden'), listed: false, text: (d) => labelOf(o.responsibleUserId, d.responsibleUserId) },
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
const recordRows = (columns: readonly Column[], records: readonly EmployeeDocumentDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportEmployeeDocuments, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
