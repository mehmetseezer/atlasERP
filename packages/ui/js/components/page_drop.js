/**
 * Sayfa tasarımında bırakma yeri: ekran koordinatından listeyi ve sırayı bulur. Sürükleme boyunca blokların yeri
 * değişmez; hesap yalnızca ölçülen dikdörtgenleri kullanır ve ağaca dokunmaz.
 */
const GAP = 6
const within = (r, x, y) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
const distance = (r, x, y) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom))

/** "0.2." → 2: listenin içinde bulunduğu bölüm sayısı */
export const levelOf = (path) => path.split('.').filter(Boolean).length
/** İç içe bölüm sayısı; bölüm olmayan blokta 0 */
export const heightOf = (node) => (node.blocks ? 1 + Math.max(0, ...node.blocks.map(heightOf)) : 0)

/** İşaretçinin altındaki en içteki liste. lists: [{ path, rect }] */
export const listUnder = (lists, x, y) =>
  lists.filter((l) => within(l.rect, x, y)).reduce((best, l) => (!best || levelOf(l.path) > levelOf(best.path) ? l : best), undefined)

/**
 * Listede bırakılacak sıra ve gösterilecek çizgi. Yan yana duran blokta soluna ya da sağına, satırı kaplayan blokta
 * üstüne ya da altına bırakılır; boş listede çizgi yerine listenin kendisi işaretlenir.
 */
export function placeIn({ rect, cells }, x, y) {
  if (!cells.length) return { index: 0, line: { left: rect.left, top: rect.top, width: rect.width, height: rect.height }, empty: true }
  const below = y > Math.max(...cells.map((c) => c.bottom))
  const near = below ? cells.length - 1 : cells.reduce((best, c, i) => (distance(c, x, y) < distance(cells[best], x, y) ? i : best), 0)
  const c = cells[near]
  const row = c.width >= rect.width * 0.9
  const after = below || (row ? y > (c.top + c.bottom) / 2 : x > (c.left + c.right) / 2)
  const line = row
    ? { left: c.left, top: (after ? c.bottom + GAP : c.top - GAP) - 1, width: c.width, height: 3 }
    : { left: (after ? c.right + GAP : c.left - GAP) - 1, top: c.top, width: 3, height: c.height }
  return { index: after ? near + 1 : near, line, empty: false }
}
