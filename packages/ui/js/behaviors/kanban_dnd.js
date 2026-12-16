/**
 * window.initAtlasKanbanDnd — SortableJS drag & drop for the data-driven kanban_board partial.
 *
 * Extracted verbatim from the legacy resources/js/app.js.
 */
import { getCsrfToken } from '../lib/csrf.js'

export function installKanbanDnd() {
  window.initAtlasKanbanDnd = function (boardEl, moveUrlTemplate, moveField) {
    if (!boardEl || !moveUrlTemplate || !window.Sortable) return
    if (boardEl.dataset.dndBound === 'true') return
    boardEl.dataset.dndBound = 'true'

    const lists = boardEl.querySelectorAll('.crm-kanban-list[data-stage-value]')
    const groupName = `atlas-kanban-${boardEl.id || Math.random().toString(36).slice(2, 7)}`
    const fmtTry = (v) =>
      new Intl.NumberFormat('tr-TR', {
        style: 'currency',
        currency: 'TRY',
        maximumFractionDigits: 0,
      }).format(v || 0)

    const recalcColumn = (listEl) => {
      const col = listEl.closest('.crm-kanban-col')
      if (!col) return
      const cards = listEl.querySelectorAll('.crm-kanban-card')
      const countEl = col.querySelector('[data-col-count]')
      if (countEl) countEl.textContent = String(cards.length)
      const totalEl = col.querySelector('[data-col-total]')
      if (totalEl && totalEl.dataset.currency === 'true') {
        let sum = 0
        cards.forEach((c) => {
          sum += Number(c.dataset.amount || 0)
        })
        totalEl.textContent = fmtTry(sum)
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
          if (!itemId || !newStage) return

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
            if (!res.ok) throw new Error('Move failed')
          } catch (err) {
            // Revert on error
            evt.from.appendChild(card)
            recalcColumn(evt.from)
            recalcColumn(evt.to)
            console.error('[Atlas Kanban DnD]', err)
          }
        },
      })
    })
  }
}
