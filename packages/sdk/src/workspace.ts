/**
 * Çalışma alanı (D365 workspace) verisi: `ui::components/workspace` bileşeninin beklediği biçim.
 * Modül kutucukları, sekmeli listeleri ve bağlantıları hazırlar; yerleşim bileşendedir.
 */

/** `href` '#liste' ise sayfa değişmez, o listenin sekmesi açılır. */
export interface WorkspaceTile {
  title: string
  value: string
  icon: string
  href?: string
  suffix?: string
  color?: string
  highlight?: boolean
  alert?: boolean
  trendLabel?: string
}

/** `badge`: rozet türü; `note`: soluk ek metin; `href`: hücrenin kendi bağlantısı (ilk hücre satırın adresini alır). */
export type WorkspaceCell = string | { readonly text: string; readonly badge?: string; readonly note?: string; readonly href?: string }

export interface WorkspaceRow {
  readonly href?: string
  readonly cells: readonly WorkspaceCell[]
}

export interface WorkspaceList {
  readonly id: string
  readonly label: string
  readonly count: number
  readonly heads: ReadonlyArray<{ readonly text: string; readonly num?: boolean }>
  readonly rows: readonly WorkspaceRow[]
  /** Listenin tamamı */
  readonly more: string
  readonly empty: string
}

export const WORKSPACE_ROWS = 10

/**
 * Sekmedeki liste: ilk satırlar gösterilir, sayı bütün kayıtlarındır. `heads` içinde `#` ile başlayan başlık sayı sütunudur.
 * `count`, kayıtlar sorguda zaten kesilmişse gerçek sayıdır.
 */
export function workspaceList<T>(
  id: string,
  label: string,
  heads: readonly string[],
  items: readonly T[],
  row: (item: T) => WorkspaceRow,
  options: { readonly more?: string; readonly empty: string; readonly count?: number }
): WorkspaceList {
  return {
    id,
    label,
    count: options.count ?? items.length,
    heads: heads.map((h) => (h.startsWith('#') ? { text: h.slice(1), num: true } : { text: h })),
    rows: items.slice(0, WORKSPACE_ROWS).map(row),
    more: options.more ?? '',
    empty: options.empty,
  }
}

export interface WorkspaceFilter {
  readonly name: string
  readonly label: string
  readonly value: string
  readonly options: ReadonlyArray<{ readonly value: string; readonly label: string }>
}

const PERIODS = [
  { value: '', label: 'Tüm tarihler' },
  { value: '7', label: 'Son 7 gün' },
  { value: '30', label: 'Son 30 gün' },
  { value: '90', label: 'Son 90 gün' },
  { value: 'year', label: 'Bu yıl' },
]

/** Çalışma alanının tarih süzgeci. `from` boşsa süzülmez; tanınmayan değer yok sayılır. `today`: YYYY-AA-GG */
export function workspacePeriod(raw: unknown, today: string): { readonly filter: WorkspaceFilter; readonly from: string } {
  const value = PERIODS.find((p) => p.value === raw)?.value ?? ''
  const from =
    value === '' ? '' : value === 'year' ? `${today.slice(0, 4)}-01-01` : new Date(Date.parse(today) - (Number(value) - 1) * 86_400_000).toISOString().slice(0, 10)
  return { filter: { name: 'period', label: 'Dönem', value, options: PERIODS }, from }
}
