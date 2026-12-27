/**
 * Alpine.data('kanbanBoard') — reusable SortableJS kanban board component.
 *
 * Extracted verbatim from the legacy resources/js/app.js.
 */
import { __ } from '../lib/i18n.js'
import Sortable from 'sortablejs'
import { getCsrfToken } from '../lib/csrf.js'
import { numberLocale } from '../lib/format.js'

export function registerKanbanBoard(Alpine) {
  Alpine.data('kanbanBoard', function (options = {}) {
    return {
      sortables: [],
      config: {
        group: 'atlas-kanban',
        updateUrlTemplate: '',
        ...options,
      },

      init() {
        this.$nextTick(() => {
          this.initSortable()
        })
      },

      initSortable() {
        this.destroySortable()
        const columnEls = this.$el.querySelectorAll('[data-kanban-column]')

        columnEls.forEach((col) => {
          const sortable = new Sortable(col, {
            group: this.config.group || 'atlas-kanban',
            animation: 200,
            ghostClass: 'kanban-ghost',
            chosenClass: 'kanban-chosen',
            dragClass: 'kanban-drag',
            fallbackOnBody: true,
            swapThreshold: 0.65,
            emptyInsertThreshold: 15,
            handle: '[data-kanban-card], .atlas-card',
            onEnd: async (evt) => {
              const itemEl = evt.item
              const fromCol = evt.from
              const toCol = evt.to
              const fromStage = fromCol.dataset.stage || fromCol.dataset.kanbanColumn
              const toStage = toCol.dataset.stage || toCol.dataset.kanbanColumn
              const itemId = itemEl.dataset.id

              if (!toStage || !itemId || (fromStage === toStage && evt.oldIndex === evt.newIndex)) {
                this.updateColumnCounts()
                return
              }

              // Optimistic UI updates
              this.updateColumnCounts()
              this.updateCardAppearance(itemEl, toStage, fromStage)
              this.recalculateCrmTotals()

              // Prepare URL and CSRF Token
              const csrf = getCsrfToken()
              let endpoint = (
                this.config.updateUrlTemplate ||
                itemEl.dataset.updateUrl ||
                ''
              ).replace(':id', itemId)

              if (!endpoint) {
                endpoint = itemEl.dataset.actionUrl || ''
              }

              if (!endpoint) {
                window.Atlas.toast.warning(__('İşlem rotası tanımlanmamış.'))
                return
              }

              try {
                const response = await fetch(endpoint, {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                    'X-CSRF-TOKEN': csrf,
                  },
                  body: JSON.stringify({
                    stage: toStage,
                    _csrf: csrf,
                  }),
                })

                const data = await response.json().catch(() => ({}))

                if (response.ok && data.success !== false) {
                  itemEl.dataset.stage = toStage
                  window.Atlas.toast.success(data.message || __('Aşama başarıyla güncellendi.'))
                } else {
                  throw new Error(data.message || __('Aşama güncellenemedi.'))
                }
              } catch (err) {
                window.Atlas.toast.error(err.message || __('Bağlantı hatası: Aşama güncellenemedi.'))

                // Rollback card to original position
                if (fromCol && itemEl) {
                  const targetSibling = fromCol.children[evt.oldIndex] || null
                  fromCol.insertBefore(itemEl, targetSibling)
                  this.updateColumnCounts()
                  this.updateCardAppearance(itemEl, fromStage, toStage)
                  this.recalculateCrmTotals()
                }
              }
            },
          })

          this.sortables.push(sortable)
        })

        this.updateColumnCounts()
      },

      updateColumnCounts() {
        const columnEls = this.$el.querySelectorAll('[data-kanban-column]')
        columnEls.forEach((col) => {
          const stage = col.dataset.stage || col.dataset.kanbanColumn
          const items = col.querySelectorAll('[data-id]')
          const badge = this.$el.querySelector(`[data-count-badge="${stage}"]`)
          if (badge) {
            badge.textContent = items.length
          }

          // Empty state container visibility
          const emptyState = col.querySelector('[data-empty-placeholder]')
          if (emptyState) {
            emptyState.style.display = items.length === 0 ? 'block' : 'none'
          }
        })
      },

      updateCardAppearance(itemEl, toStage, fromStage) {
        const titleEl = itemEl.querySelector('[data-kanban-title]')
        if (titleEl) {
          if (['done', 'hired', 'won', 'repaired'].includes(toStage)) {
            titleEl.classList.add('line-through', 'text-slate-400')
          } else {
            titleEl.classList.remove('line-through', 'text-slate-400')
          }
        }
      },

      recalculateCrmTotals() {
        const columnEls = this.$el.querySelectorAll('[data-kanban-column]')
        let totalExpected = 0
        let totalWon = 0
        let activeCount = 0
        let wonCount = 0

        columnEls.forEach((col) => {
          const stage = col.dataset.stage || col.dataset.kanbanColumn
          const items = col.querySelectorAll('[data-id]')
          let colTotal = 0

          items.forEach((item) => {
            const rev = parseFloat(item.dataset.revenue || '0') || 0
            colTotal += rev

            if (stage === 'won') {
              totalWon += rev
              wonCount++
            } else {
              totalExpected += rev
              activeCount++
            }
          })

          const colTotalBadge = this.$el.querySelector(`[data-col-total="${stage}"]`)
          if (colTotalBadge) {
            colTotalBadge.textContent = '₺' + colTotal.toLocaleString(numberLocale())
          }
        })

        // Update KPI stat cards if present on page
        const kpiExpected = document.querySelector('[data-kpi="totalExpectedRevenue"]')
        if (kpiExpected) {
          kpiExpected.textContent =
            '₺' + totalExpected.toLocaleString(numberLocale(), { minimumFractionDigits: 2 })
        }
        const kpiWon = document.querySelector('[data-kpi="totalWonRevenue"]')
        if (kpiWon) {
          kpiWon.textContent = '₺' + totalWon.toLocaleString(numberLocale(), { minimumFractionDigits: 2 })
        }
      },

      destroySortable() {
        this.sortables.forEach((s) => {
          try {
            s.destroy()
          } catch {
            // ignore
          }
        })
        this.sortables = []
      },

      destroy() {
        this.destroySortable()
      },
    }
  })
}
