/** Satış ve pazarlama · Satış hedefleri: dışa aktarma (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportTargets,
  ListTeams,
  ListTargetLinkChoices,
  TargetScopeOptions,
  type TargetDto,
} from '../../../contracts/index.ts'

const PREFIX = 'targets'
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
  const [team, baseUser] = await Promise.all([
    readable(async () =>
      (await ctx.queries.ask(ListTeams, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
    readable(() => ctx.queries.ask(ListTargetLinkChoices, { source: 'baseUser' })),
  ])
  return {
    scope: TargetScopeOptions,
    teamId: team,
    userId: baseUser,
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: TargetDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('Hedef kime'), listed: true, text: (d) => labelOf(o.scope, d.scope) },
  { label: __('Ekip'), listed: true, text: (d) => labelOf(o.teamId, d.teamId) },
  { label: __('Kişi'), listed: true, text: (d) => labelOf(o.userId, d.userId) },
  { label: __('Yıl'), listed: true, digits: 0, text: (d) => String(d.year ?? '') },
  { label: __('Yıllık ciro hedefi'), listed: true, digits: 2, text: (d) => d.annualRevenue ?? '' },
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
const recordRows = (columns: readonly Column[], records: readonly TargetDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportTargets, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
