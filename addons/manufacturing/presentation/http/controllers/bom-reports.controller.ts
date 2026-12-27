/** Üretim · Ürün reçeteleri: dışa aktarma (üreten: atlas make:entity). */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportBoms,
  ListRoutings,
  ListBomLinkChoices,
  BomMachine,
  BomKindOptions,
  type BomDto,
} from '../../../contracts/index.ts'

const PREFIX = 'boms'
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
  const [productVariant, routing] = await Promise.all([
    readable(() => ctx.queries.ask(ListBomLinkChoices, { source: 'productVariant' })),
    readable(async () =>
      (await ctx.queries.ask(ListRoutings, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
  ])
  return {
    variantId: productVariant,
    kind: BomKindOptions,
    routingId: routing,
    isDefault: YES_NO,
    status: BomMachine.states.map((s): Option => ({ value: s.id, label: s.label })),
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: BomDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('Reçete kodu'), listed: true, text: (d) => d.code },
  { label: __('Mamul'), listed: true, text: (d) => labelOf(o.variantId, d.variantId) },
  { label: __('Sürüm'), listed: true, text: (d) => d.revision },
  { label: __('Tür'), listed: true, text: (d) => labelOf(o.kind, d.kind) },
  { label: __('Üretilen miktar'), listed: true, digits: 0, text: (d) => d.qty },
  { label: __('Rota'), listed: true, text: (d) => labelOf(o.routingId, d.routingId) },
  { label: __('Geçerlilik başlangıcı'), listed: false, text: (d) => dmy(d.validFrom) },
  { label: __('Geçerlilik bitişi'), listed: false, text: (d) => dmy(d.validTo) },
  { label: __('Varsayılan reçete'), listed: false, text: (d) => labelOf(o.isDefault, String(d.isDefault)) },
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
const recordRows = (columns: readonly Column[], records: readonly BomDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportBoms, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
