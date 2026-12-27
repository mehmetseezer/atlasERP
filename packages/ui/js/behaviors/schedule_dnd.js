/** window.initAtlasScheduleDnd — schedule_board kartlarını gün ve satır arasında taşır (SortableJS). */
import { __ } from '../lib/i18n.js'
import { getCsrfToken } from '../lib/csrf.js'

export function installScheduleDnd() {
  window.initAtlasScheduleDnd = function (boardEl, moveUrl) {
    if (!boardEl || !moveUrl || !window.Sortable || boardEl.dataset.dndBound === 'true') return
    boardEl.dataset.dndBound = 'true'
    boardEl.querySelectorAll('.ax-schedule__cell').forEach((cell) => {
      window.Sortable.create(cell, {
        group: boardEl.id,
        draggable: '.is-movable',
        animation: 160,
        ghostClass: 'opacity-40',
        onEnd: async ({ item, from, to, oldIndex }) => {
          if (from === to) return
          try {
            const res = await fetch(moveUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'X-CSRF-TOKEN': getCsrfToken() },
              body: JSON.stringify({ item: item.dataset.item, row: to.dataset.row, date: to.dataset.date, _csrf: getCsrfToken() }),
            })
            const body = await res.json().catch(() => ({}))
            if (!res.ok) throw new Error(body.error?.message || __('Kart taşınamadı.'))
            // Bir operasyonun taşınması sonrakileri de kaydırır: pano sunucuda yeniden hesaplanır.
            window.location.reload()
          } catch (err) {
            from.insertBefore(item, [...from.children].filter((x) => x !== item)[oldIndex] || null)
            window.Atlas?.toast?.error(err.message, __('Kart taşınamadı'))
          }
        },
      })
    })
  }
}
