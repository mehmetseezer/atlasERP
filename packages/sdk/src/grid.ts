/**
 * Liste ekranının sunucu tarafı süzgeci ve sayfalaması (Modül Kitapçığı 02, "Kurallar" 3). Hızlı filtre seçilen tek
 * alanda "ile başlar" eşleşmesi yapar (`?qf=<alan>&q=<değer>`), sayfa `?page=&perPage=` ile gelir. Sonuçtaki `grid`
 * doğrudan `ui::components/data_table` bileşenine verilir.
 */
import { __ } from '@atlas/kernel'
export interface GridField<R> {
  readonly value: string
  readonly label: string
  /** Eşleşecek metin; verilmezse satırın aynı adlı alanı */
  readonly text?: (row: R) => string
}

export interface Grid {
  /** Filtreye uyan kayıt sayısı (bütün sayfalar) */
  readonly total: number
  /** Kayıt var ya da filtre uygulanmış: tablo gösterilir, yoksa boş durum */
  readonly shown: boolean
  readonly quickFilter: { readonly fields: ReadonlyArray<{ readonly value: string; readonly label: string }> } | undefined
  readonly pagination:
    | { readonly total: number; readonly perPage: number; readonly currentPage: number; readonly lastPage: number; readonly hasPrevPage: boolean; readonly hasNextPage: boolean }
    | undefined
  readonly emptyText: string
}

export const GRID_PAGE_SIZES = [15, 25, 50, 100] as const
const DEFAULT_SIZE = 50

const fold = (value: string) => value.trim().toLocaleLowerCase('tr')

export function gridPage<R extends object>(
  query: Readonly<Record<string, unknown>>,
  all: readonly R[],
  fields: ReadonlyArray<GridField<R>>
): { rows: R[]; grid: Grid } {
  const term = fields.length && typeof query.q === 'string' ? fold(query.q) : ''
  const field = fields.find((f) => f.value === query.qf) ?? fields[0]
  const textOf = (row: R) => String((field!.text ? field!.text(row) : (row as Record<string, unknown>)[field!.value]) ?? '')
  const found = term ? all.filter((row) => fold(textOf(row)).startsWith(term)) : all
  const asked = Number(query.perPage)
  const perPage = (GRID_PAGE_SIZES as readonly number[]).includes(asked) ? asked : DEFAULT_SIZE
  const total = found.length
  const lastPage = Math.max(1, Math.ceil(total / perPage))
  const page = Math.trunc(Number(query.page))
  const currentPage = Math.min(Math.max(1, Number.isFinite(page) ? page : 1), lastPage)
  return {
    rows: found.slice((currentPage - 1) * perPage, currentPage * perPage),
    grid: gridOf({ total, page: currentPage, perPage, filtered: term !== '' || query.mine === '1' || query.open === '1' }, fields),
  }
}

/** Bellekte süzülen durumlu listede "Açık kayıtlar" görünümü (`?open=1`) */
export const openRows = <R extends { readonly status: string }>(query: Readonly<Record<string, unknown>>, rows: readonly R[], open: readonly string[]): readonly R[] =>
  query.open === '1' ? rows.filter((r) => open.includes(r.status)) : rows

/** Süzülmüş ve sayfalanmış listenin tablo bileşenine giden durumu */
export function gridOf(
  { total, page, perPage, filtered }: { total: number; page: number; perPage: number; filtered: boolean },
  fields: ReadonlyArray<{ readonly value: string; readonly label: string }>
): Grid {
  const lastPage = Math.max(1, Math.ceil(total / perPage))
  return {
    total,
    shown: total > 0 || filtered,
    quickFilter: fields.length ? { fields: fields.map(({ value, label }) => ({ value, label })) } : undefined,
    // Tek küçük sayfaya sığan listede sayfalama çubuğu gösterilmez.
    pagination:
      total > GRID_PAGE_SIZES[0]
        ? { total, perPage, currentPage: page, lastPage, hasPrevPage: page > 1, hasNextPage: page < lastPage }
        : undefined,
    emptyText: total ? '' : __('Filtreye uyan kayıt yok.'),
  }
}
