/**
 * Birleşik kaynak (ADR-0060): bir ana kaydın satırlarına bağlı kayıtlar eklenir. Kaynaklar kendi sorgularıyla, kendi
 * izin ve şirket süzgeçleriyle okunur; birleştirme okunan kayıtlar üzerindedir, veritabanına yeni bir yol açılmaz.
 */
export type PageRow = Readonly<Record<string, unknown>>
/** Kaynak → kayıtlar; görme izni yoksa null */
export type PageData = Readonly<Record<string, readonly PageRow[] | null>>

export interface PageLink {
  /** Bağlı kaydın satırdaki adı; alanları `ad.alan` olarak okunur */
  readonly as: string
  readonly source: string
  /** `from`: daha önce eklenmiş kayıtlardaki alan; `to`: bağlanan kayıttaki alan. Kaydın kimliği `id`dir. */
  readonly from: string
  readonly to: string
  /** Eşi olmayan satır çıkarılır; verilmezse satır boş alanlarla kalır */
  readonly required?: boolean
}
export interface PageJoin {
  /** Ana kayıt; alanları önek almaz */
  readonly from: string
  readonly links: readonly PageLink[]
}

/** Birleşimin en çok satırı; aşan sorgu eksik sonuç yerine uyarı gösterir. */
export const MAX_JOINED = 50_000

export const valueAt = (row: PageRow, path: string): unknown =>
  path.split('.').reduce<unknown>((v, k) => (v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined), row)
const keyAt = (row: PageRow, path: string): string => {
  const v = valueAt(row, path)
  return v === null || v === undefined ? '' : String(v)
}

/** null: kaynaklardan birini görme izni yok; undefined: sonuç MAX_JOINED satırı aşıyor */
export function joinRows(join: PageJoin, data: PageData, max = MAX_JOINED): readonly PageRow[] | null | undefined {
  if ([join.from, ...join.links.map((l) => l.source)].some((s) => data[s] === null)) return null
  let rows = data[join.from] ?? []
  for (const link of join.links) {
    const known = Map.groupBy(data[link.source] ?? [], (r) => keyAt(r, link.to))
    const next: PageRow[] = []
    for (const row of rows) {
      const key = keyAt(row, link.from)
      // Boş değer hiçbir kayıtla eşleşmez.
      const found = key ? (known.get(key) ?? []) : []
      if (!found.length && !link.required) next.push({ ...row, [link.as]: null })
      for (const other of found) next.push({ ...row, [link.as]: other })
      if (next.length > max) return undefined
    }
    rows = next
  }
  return rows
}

/**
 * Bire çok bağlantıda aynı kayıt birkaç satırda yinelenir. Alanın sahibi olan kayıt bir kez alınır; böylece iki faturalı
 * siparişin tutarı iki kez toplanmaz.
 */
export function ownRows(join: PageJoin | undefined, field: string, rows: readonly PageRow[]): readonly PageRow[] {
  if (!join) return rows
  const as = field.includes('.') ? field.slice(0, field.indexOf('.')) : ''
  const id = join.links.some((l) => l.as === as) ? `${as}.id` : 'id'
  const seen = new Set<string>()
  return rows.filter((row) => {
    const key = keyAt(row, id)
    if (!key) return true
    return !seen.has(key) && Boolean(seen.add(key))
  })
}
