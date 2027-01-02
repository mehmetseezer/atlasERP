/** Yeni deponun raf düzeni: koridor, raf ve göz kodlarını üretir (`A-01-1`). */
export const MAX_GRID = 2000

/** "A-C" → A, B, C · "A, D, KURU" → aynen. Boş metin koridorsuzdur; okunamayan yazımda undefined. */
export function expandAisles(text: string): string[] | undefined {
  const out: string[] = []
  for (const part of text.toUpperCase().split(',').map((p) => p.trim()).filter(Boolean)) {
    const range = /^([A-Z])\s*-\s*([A-Z])$/.exec(part)
    if (range) {
      const [from, to] = [range[1]!.charCodeAt(0), range[2]!.charCodeAt(0)]
      if (from > to) return undefined
      for (let c = from; c <= to; c++) out.push(String.fromCharCode(c))
    } else if (/^[A-Z0-9]{1,10}$/.test(part)) out.push(part)
    else return undefined
  }
  return [...new Set(out)]
}

export interface ShelfCell {
  readonly code: string
  readonly aisle: string
  readonly rack: number
  readonly level: number
}

/** Raf numarası sıralama bozulmasın diye en az iki hanedir; tek gözlü rafta göz numarası yazılmaz. */
export function shelfGrid(aisles: readonly string[], racks: number, levels: number): ShelfCell[] {
  const width = Math.max(2, String(racks).length)
  const cells: ShelfCell[] = []
  for (const aisle of aisles.length ? aisles : [''])
    for (let rack = 1; rack <= racks; rack++)
      for (let level = 1; level <= levels; level++)
        cells.push({ code: [aisle, String(rack).padStart(width, '0'), levels > 1 ? String(level).padStart(String(levels).length, '0') : ''].filter(Boolean).join('-'), aisle, rack, level })
  return cells
}
