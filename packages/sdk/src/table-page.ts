/**
 * Veritabanında süzülen ve sayfalanan liste (Modül Kitapçığı 02, "Kurallar" 3). Denetleyici `pageRequest` ile isteği
 * okur, sorgu işleyicisi `tablePage` ile yalnızca o sayfayı okur, `pageGrid` sonucu `ui::components/data_table`
 * girdisine çevirir. Büyümeyen tanım listeleri (aşama, birim, ekip) `gridPage` ile bellekte süzülebilir.
 */
import { GRID_PAGE_SIZES, gridOf, type Grid } from './grid.ts'
import { pageSize } from '@atlas/kernel'
import { InputReader } from './input.ts'
import type { ScopedTable, SqlValue, TableFilter, TableQuery, TableRow } from './module.ts'

export interface PageRequest {
  readonly page: number
  readonly perPage: number
  /** Süzülen alan ve "ile başlar" metni */
  readonly field?: string
  readonly term?: string
  /** Bağlı kayıt alanında metin yerine, etiketi eşleşen kayıtların kimlikleri */
  readonly ids?: readonly string[]
  /** Yalnızca oturumdaki kullanıcının kayıtları */
  readonly mine?: boolean
  /** Yalnızca açık (işi bitmemiş) kayıtlar */
  readonly open?: boolean
}
export interface PageResult<T> {
  readonly rows: T[]
  readonly total: number
  /** Gösterilen sayfa; istenen sayfa sınır dışındaysa son sayfa */
  readonly page: number
}

export interface ListField {
  readonly value: string
  readonly label: string
  /** Bağlı kayıt alanı: etiketi metinle başlayan kayıtlar aranır */
  readonly options?: ReadonlyArray<{ readonly value: string; readonly label: string }>
}

const FIRST: PageRequest = { page: 1, perPage: 50 }
const fold = (value: string) => value.trim().toLocaleLowerCase('tr')

/** `?qf=&q=&page=&perPage=&mine=1&open=1` */
export function pageRequest(query: Readonly<Record<string, unknown>>, fields: readonly ListField[]): PageRequest {
  const term = typeof query.q === 'string' ? query.q.trim().slice(0, 200) : ''
  const field = fields.find((f) => f.value === query.qf) ?? fields[0]
  const page = Math.trunc(Number(query.page))
  const perPage = Number(query.perPage)
  return {
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
    perPage: (GRID_PAGE_SIZES as readonly number[]).includes(perPage) ? perPage : pageSize(),
    ...(term && field ? { field: field.value, term } : {}),
    ...(term && field?.options ? { ids: field.options.filter((o) => fold(o.label).startsWith(fold(term))).map((o) => o.value) } : {}),
    ...(query.mine === '1' ? { mine: true } : {}),
    ...(query.open === '1' ? { open: true } : {}),
  }
}

export function pageGrid<T, V>(request: PageRequest, result: PageResult<T>, fields: readonly ListField[], view: (row: T) => V): { rows: V[]; grid: Grid } {
  return { rows: result.rows.map(view), grid: gridOf({ total: result.total, page: result.page, perPage: request.perPage, filtered: !!(request.term || request.mine || request.open) }, fields) }
}

/** Sorgu girdisindeki `grid`; verilmezse ilk sayfa. */
export function readPageRequest(r: InputReader): PageRequest {
  const g = r.nested('grid')
  const page = g.int('page', { min: 1 }) ?? FIRST.page
  const perPage = g.int('perPage', { min: 1, max: GRID_PAGE_SIZES.at(-1)! }) ?? FIRST.perPage
  const field = g.text('field', { max: 60 })
  const term = g.text('term')
  const ids = g.has('ids') ? g.list('ids', { max: Number.MAX_SAFE_INTEGER }) : undefined
  const mine = g.bool('mine')
  const open = g.bool('open')
  r.absorb('grid', g)
  return { page, perPage, ...(field && term ? { field, term } : {}), ...(field && term && ids ? { ids } : {}), ...(mine ? { mine } : {}), ...(open ? { open } : {}) }
}

/** Yalnızca `grid` alan sayfa sorgularının `validate` işlevi */
export function pageInput(input: unknown): { grid: PageRequest } {
  const r = new InputReader(input)
  const grid = readPageRequest(r)
  r.done()
  return { grid }
}

/** Süzülebilen alan → tablo kolonu; başka türlü aranan alan süzgeçlerini kendi yazar, herhangi biri tutan kayıt gelir. */
export type PageColumns<R extends TableRow> = Readonly<
  Record<string, (keyof R & string) | ((search: { readonly term: string; readonly ids: readonly string[] }) => ReadonlyArray<TableFilter<R>> | Promise<ReadonlyArray<TableFilter<R>>>)>
>

type ViewFilter<R extends TableRow> = ReadonlyArray<TableFilter<R>> | (() => Promise<ReadonlyArray<TableFilter<R>>>)

/** Hazır görünümlerin süzgeçleri; herhangi biri tutan kayıt gelir. İşlev yalnızca görünüm seçilince çalışır. */
export interface PageViews<R extends TableRow> {
  /** `grid.mine`: kullanıcının kayıtları. Sahip kolonu yoksa `ctx.activity.openedByMe` ile bulunur. */
  readonly mine?: ViewFilter<R>
  /** `grid.open`: işi bitmemiş kayıtlar */
  readonly open?: ViewFilter<R>
}

/** Sorgunun istenen sayfası. Sıralamanın sonuna `id` eklenir; eşit değerler sayfalar arasında yer değiştirmez. */
export async function tablePage<R extends TableRow & { id: string }>(
  table: Pick<ScopedTable<R>, 'select' | 'total'>,
  { views, ...query }: Omit<TableQuery<R>, 'limit' | 'offset'> & { readonly views?: PageViews<R> },
  request: PageRequest,
  columns: PageColumns<R>
): Promise<PageResult<R>> {
  const column = request.field && request.term ? columns[request.field] : undefined
  const term = request.term ?? ''
  const group =
    typeof column === 'function'
      ? await column({ term, ids: request.ids ?? [] })
      : [{ [column ?? '']: request.ids ? { in: request.ids } : { startsWith: term } } as unknown as TableFilter<R>]
  const chosen: Array<ReadonlyArray<TableFilter<R>>> = []
  for (const view of [request.mine ? views?.mine : undefined, request.open ? views?.open : undefined])
    if (view) chosen.push(typeof view === 'function' ? await view() : view)
  const filtered = { ...query, anyOf: [...(query.anyOf ?? []), ...chosen, ...(column ? [group] : [])] }
  const total = await table.total(filtered)
  const page = Math.min(request.page, Math.max(1, Math.ceil(total / request.perPage)))
  const order = query.orderBy ?? []
  const rows = total
    ? await table.select({
        ...filtered,
        orderBy: [...order, ['id', order.at(-1)?.[1] ?? 'asc']],
        limit: request.perPage,
        offset: (page - 1) * request.perPage,
      })
    : []
  return { rows, total, page }
}

/**
 * Kayıt görme kuralı süzgeç olarak yazılır (`anyOf` grubu); tek kayıtta aynı kural bununla denetlenir. Liste ile kayıt
 * ekranı aynı tanımı kullanır. `startsWith` kayıt kuralında kullanılmaz.
 */
export function matchesAny<R extends TableRow>(group: ReadonlyArray<TableFilter<R>>, row: Partial<R>): boolean {
  const holds = (value: SqlValue | undefined, condition: unknown): boolean => {
    if (condition === null || typeof condition !== 'object') return (value ?? null) === condition
    if ('in' in condition) return (condition.in as unknown[]).includes(value)
    if ('notIn' in condition) return !(condition.notIn as unknown[]).includes(value)
    if ('not' in condition) return (value ?? null) !== condition.not
    throw new TypeError('Kayıt kuralında yalnızca eşitlik, in, notIn ve not kullanılabilir.')
  }
  return group.some((filter) => Object.entries(filter).every(([column, c]) => c === undefined || holds(row[column], c)))
}
