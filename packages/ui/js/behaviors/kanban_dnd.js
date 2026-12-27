/**
 * window.initAtlasKanbanDnd — SortableJS drag & drop for the data-driven kanban_board partial.
 *
 * Extracted verbatim from the legacy resources/js/app.js.
 */
import { __ } from '../lib/i18n.js'
import { getCsrfToken } from '../lib/csrf.js'
import { numberLocale } from '../lib/format.js'

export function installKanbanDnd() {
  window.initAtlasKanbanDnd = function (boardEl, moveUrlTemplate, moveField) {
    if (!boardEl || !moveUrlTemplate || !window.Sortable) return
    if (boardEl.dataset.dndBound === 'true') return
    boardEl.dataset.dndBound = 'true'

    const lists = boardEl.querySelectorAll('.crm-kanban-list[data-stage-value]')
    const groupName = `atlas-kanban-${boardEl.id || Math.random().toString(36).slice(2, 7)}`
    const fmtTry = (v) =>
      new Intl.NumberFormat(numberLocale(), {
        style: 'currency',
        currency: 'TRY',
        maximumFractionDigits: 0,
      }).format(v || 0)

    const recalcColumn = (listEl) => {
      const col = listEl.closest('.crm-kanban-col')
      if (!col) return
      const cards = listEl.querySelectorAll('.crm-kanban-card')
      const countEl = col.querySelector('[data-col-count]')
      if (countEl) countEl.textContent = String(cards.length + Number(listEl.dataset.hiddenCount || 0))
      const totalEl = col.querySelector('[data-col-total]')
      const digits = totalEl?.dataset.digits
      if (totalEl && (totalEl.dataset.currency === 'true' || digits)) {
        let sum = Number(listEl.dataset.hiddenAmount || 0)
        cards.forEach((c) => {
          sum += Number(c.dataset.amount || 0)
        })
        totalEl.textContent = digits
          ? sum.toLocaleString(numberLocale(), { minimumFractionDigits: Number(digits), maximumFractionDigits: 2 })
          : fmtTry(sum)
      }
    }

    lists.forEach((listEl) => {
      window.Sortable.create(listEl, {
        group: groupName,
        animation: 160,
        ghostClass: 'opacity-40',
        chosenClass: 'ring-2',
        dragClass: 'shadow-lg',
        onEnd: async (evt) => {
          if (evt.from === evt.to) return
          const card = evt.item
          const itemId = card?.dataset?.itemId
          const newStage = evt.to?.dataset?.stageValue
          // Kart eski yerine, eski sırasına döner.
          const revert = () => {
            const siblings = [...evt.from.children].filter((x) => x !== card)
            evt.from.insertBefore(card, siblings[evt.oldIndex] || null)
            recalcColumn(evt.from)
            recalcColumn(evt.to)
          }
          // Değersiz sütun ("Belirtilmemiş") yalnızca kaynak olabilir.
          if (!itemId || !newStage) return revert()

          recalcColumn(evt.from)
          recalcColumn(evt.to)

          const url = moveUrlTemplate.replace(':id', encodeURIComponent(itemId))
          try {
            const res = await fetch(url, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json',
                'X-CSRF-TOKEN': getCsrfToken(),
              },
              body: JSON.stringify({ [moveField || 'status']: newStage, _csrf: getCsrfToken() }),
            })
            const body = await res.json().catch(() => ({}))
            if (!res.ok) throw new Error(body.error?.message || __('Kart taşınamadı.'))
            // Onaya giden kayıt bırakıldığı sütunda durmaz.
            if (body.column && body.column !== newStage) window.location.reload()
          } catch (err) {
            revert()
            window.Atlas?.toast?.error(err.message, __('Kart taşınamadı'))
            console.error('[Atlas Kanban DnD]', err)
          }
        },
      })
    })
  }
}
