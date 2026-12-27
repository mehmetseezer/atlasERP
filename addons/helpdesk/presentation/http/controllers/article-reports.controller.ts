/** Destek · Makaleler: dışa aktarma (üreten: atlas make:entity). */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportArticles,
  ListCategories,
  ArticleMachine,
  type ArticleDto,
} from '../../../contracts/index.ts'

const PREFIX = 'articles'
interface Option {
  readonly value: string
  readonly label: string
}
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
  const [category] = await Promise.all([
    readable(async () =>
      (await ctx.queries.ask(ListCategories, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
    ),
  ])
  return {
    categoryId: category,
    isPublic: YES_NO,
    status: ArticleMachine.states.map((s): Option => ({ value: s.id, label: s.label })),
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: ArticleDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('Makale no'), listed: true, text: (d) => d.number },
  { label: __('Başlık'), listed: true, text: (d) => d.title },
  { label: __('Kategori'), listed: true, text: (d) => labelOf(o.categoryId, d.categoryId) },
  { label: __('Metin'), listed: false, text: (d) => d.body },
  { label: __('Müşteriyle paylaşılabilir'), listed: true, text: (d) => labelOf(o.isPublic, String(d.isPublic)) },
  { label: __('Yanıtta kullanım'), listed: true, digits: 0, text: (d) => String(d.helpfulCount) },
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
const recordRows = (columns: readonly Column[], records: readonly ArticleDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportArticles, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
