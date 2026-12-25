/** Bordro · Ücret tanımları: dışa aktarma (üreten: atlas make:entity). */
import { AuthorizationError } from '@atlas/kernel'
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportContracts,
  ListIncentives,
  ListContractLinkChoices,
  ContractWageTypeOptions,
  ContractWagePeriodOptions,
  ContractSgkStatusOptions,
  ContractDisabilityDegreeOptions,
  type ContractDto,
} from '../../../contracts/index.ts'

const PREFIX = 'contracts'
interface Option {
  readonly value: string
  readonly label: string
}
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
const labelOf = (options: readonly Option[], value: string | null) =>
  value ? (options.find((x) => x.value === value)?.label ?? 'Listede olmayan kayıt') : ''
const YES_NO: readonly Option[] = [{ value: 'true', label: 'Evet' }, { value: 'false', label: 'Hayır' }]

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
  const [hrEmployee, incentive] = await Promise.all([
    readable(() => ctx.queries.ask(ListContractLinkChoices, { source: 'hrEmployee' })),
    readable(async () =>
      (await ctx.queries.ask(ListIncentives, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
  ])
  return {
    employeeId: hrEmployee,
    isMinimumWage: YES_NO,
    wageType: ContractWageTypeOptions,
    wagePeriod: ContractWagePeriodOptions,
    sgkStatus: ContractSgkStatusOptions,
    incentiveId: incentive,
    disabilityDegree: ContractDisabilityDegreeOptions,
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: ContractDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: 'Tanım no', listed: true, text: (d) => d.number },
  { label: 'Personel', listed: true, text: (d) => labelOf(o.employeeId, d.employeeId) },
  { label: 'Geçerlilik başlangıcı', listed: true, text: (d) => dmy(d.validFrom) },
  { label: 'Asgari ücretli', listed: true, text: (d) => labelOf(o.isMinimumWage, String(d.isMinimumWage)) },
  { label: 'Ücret türü', listed: true, text: (d) => labelOf(o.wageType, d.wageType) },
  { label: 'Ücret dönemi', listed: true, text: (d) => labelOf(o.wagePeriod, d.wagePeriod) },
  { label: 'Ücret (TL)', listed: false, digits: 2, text: (d) => d.amount ?? '' },
  { label: 'SGK durumu', listed: false, text: (d) => labelOf(o.sgkStatus, d.sgkStatus) },
  { label: 'SGK teşviki', listed: false, text: (d) => labelOf(o.incentiveId, d.incentiveId) },
  { label: 'Engellilik derecesi', listed: false, text: (d) => labelOf(o.disabilityDegree, d.disabilityDegree) },
  { label: 'BES kesintisi (%)', listed: false, digits: 0, text: (d) => d.besRate ?? '' },
  { label: 'Yıl içi devreden vergi matrahı (TL)', listed: false, digits: 2, text: (d) => d.openingTaxBase ?? '' },
  { label: 'Not', listed: false, text: (d) => d.notes },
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
const recordRows = (columns: readonly Column[], records: readonly ContractDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportContracts, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
