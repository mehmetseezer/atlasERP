/** Kalite · DÖF aksiyonları: dışa aktarma (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportCapaActions,
  ListCapas,
  ListCapaActionLinkChoices,
  CapaActionMachine,
  type CapaActionDto,
} from '../../../contracts/index.ts'

const PREFIX = 'capa-actions'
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
  const [capa, baseUser] = await Promise.all([
    readable(async () =>
      (await ctx.queries.ask(ListCapas, {})).map((d) => ({ value: d.id, label: d.number || d.id }))
    ),
    readable(() => ctx.queries.ask(ListCapaActionLinkChoices, { source: 'baseUser' })),
  ])
  return {
    capaId: capa,
    ownerId: baseUser,
    status: CapaActionMachine.states.map((s): Option => ({ value: s.id, label: s.label })),
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: CapaActionDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('Aksiyon'), listed: true, text: (d) => d.subject },
  { label: __('DÖF'), listed: true, text: (d) => labelOf(o.capaId, d.capaId) },
  { label: __('Sorumlu'), listed: true, text: (d) => labelOf(o.ownerId, d.ownerId) },
  { label: __('Termin'), listed: true, text: (d) => dmy(d.dueOn) },
  { label: __('Açıklama'), listed: false, text: (d) => d.notes },
  { label: __('Bitiş tarihi'), listed: true, text: (d) => dmy(d.doneOn) },
  { label: __('Kanıt'), listed: false, text: (d) => d.evidence },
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
const recordRows = (columns: readonly Column[], records: readonly CapaActionDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportCapaActions, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
