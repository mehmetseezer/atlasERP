/** Filo · Yasal takip: dışa aktarma (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportCompliances,
  ListVehicles,
  ListComplianceLinkChoices,
  ComplianceTypeOptions,
  type ComplianceDto,
} from '../../../contracts/index.ts'

const PREFIX = 'compliances'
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
  const [vehicle, baseUser] = await Promise.all([
    readable(async () =>
      (await ctx.queries.ask(ListVehicles, {})).map((d) => ({ value: d.id, label: d.plate || d.id }))
    ),
    readable(() => ctx.queries.ask(ListComplianceLinkChoices, { source: 'baseUser' })),
  ])
  return {
    vehicleId: vehicle,
    driverUserId: baseUser,
    type: ComplianceTypeOptions,
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: ComplianceDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('Kayıt no'), listed: true, text: (d) => d.number },
  { label: __('Araç'), listed: true, text: (d) => labelOf(o.vehicleId, d.vehicleId) },
  { label: __('Sürücünün kullanıcısı'), listed: true, text: (d) => labelOf(o.driverUserId, d.driverUserId) },
  { label: __('Tür'), listed: true, text: (d) => labelOf(o.type, d.type) },
  { label: __('Başlangıç'), listed: true, text: (d) => dmy(d.validFrom) },
  { label: __('Bitiş (MTV: son ödeme)'), listed: true, text: (d) => dmy(d.validTo) },
  { label: __('Poliçe no'), listed: false, text: (d) => d.policyNo },
  { label: __('Sigorta şirketi'), listed: false, text: (d) => d.insurer },
  { label: __('Tutar (TL)'), listed: false, digits: 2, text: (d) => d.amount ?? '' },
  { label: __('Ödeme tarihi'), listed: false, text: (d) => dmy(d.paidOn) },
  { label: __('Son hatırlatma (gün kala)'), listed: false, digits: 0, text: (d) => String(d.remindedDays ?? '') },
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
const recordRows = (columns: readonly Column[], records: readonly ComplianceDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportCompliances, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
