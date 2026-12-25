/**
 * Body'ye taşınan açılır panelleri (lookup, takvim) tetikleyici kutusuna bağlar.
 * Panel `position: fixed` olduğundan her kaydırmada yeniden hesaplanır; dinleyici capture ile
 * kurulmalıdır, çünkü iç kaydırma alanlarının (.ax-content, modal) scroll olayı window'a çıkmaz.
 */
import { cssRect, cssViewport } from './zoom.js'

const GAP = 4
const MARGIN = 8

/**
 * Dikey konum. Altta `height` kadar yer yoksa ve üst taraf daha genişse panel yukarı açılır; o zaman
 * `bottom` ile sabitlenir ki içeriği kısalan panel de kutuya bitişik kalsın.
 */
export function anchorStyle(rect, viewport, height) {
  const below = viewport.height - rect.bottom - GAP - MARGIN
  const above = rect.top - GAP - MARGIN
  const openUp = below < height && above > below
  const edge = openUp ? `bottom:${viewport.height - rect.top + GAP}px` : `top:${rect.bottom + GAP}px`
  return `position:fixed;${edge};max-height:${Math.max(0, openUp ? above : below)}px;z-index:90;`
}

/** Kutu, pencerenin ya da içinde durduğu bir kaydırma alanının tamamen dışına çıktı mı? */
export function isScrolledAway(el) {
  const r = cssRect(el)
  if (r.bottom <= 0 || r.top >= cssViewport().height) return true
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (!/auto|scroll/.test(getComputedStyle(p).overflowY)) continue
    const clip = cssRect(p)
    if (r.bottom <= clip.top || r.top >= clip.bottom) return true
  }
  return false
}
