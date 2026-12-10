/* ============================================================================
   Atlas ERP — CRM v2 Client Engine (Kanban Drag & Drop + Lost Reason Modal)
   Self-contained module script served via /addon-assets/crm/crm.js
   ============================================================================ */
;(function () {
  function getCsrfToken() {
    const meta = document.querySelector('meta[name="csrf-token"]')
    return meta ? meta.content : ''
  }

  function formatTRY(amount) {
    return new Intl.NumberFormat('tr-TR', {
      style: 'currency',
      currency: 'TRY',
      maximumFractionDigits: 0,
    }).format(Number(amount) || 0)
  }

  function showToast(type, title, message) {
    if (window.Alpine && window.Alpine.store && window.Alpine.store('toasts')) {
      window.Alpine.store('toasts').add({ type, title, message })
    }
  }

  function recalculateColumnHeaders() {
    document.querySelectorAll('[data-crm-col]').forEach((colEl) => {
      const list = colEl.querySelector('.crm-kanban-list')
      if (!list) return
      const cards = Array.from(list.querySelectorAll('.crm-kanban-card'))
      let total = 0
      cards.forEach((c) => {
        total += Number(c.dataset.revenue || 0)
      })
      const countEl = colEl.querySelector('[data-col-count]')
      const totalEl = colEl.querySelector('[data-col-total]')
      if (countEl) countEl.textContent = String(cards.length)
      if (totalEl) totalEl.textContent = formatTRY(total)
    })
  }

  function updateTopKpis(stats) {
    if (!stats) return
    const map = {
      '[data-kpi-active-rev]': formatTRY(stats.totalExpectedRevenue),
      '[data-kpi-weighted]': formatTRY(stats.weightedForecast),
      '[data-kpi-won-rev]': formatTRY(stats.totalWonRevenue),
      '[data-kpi-win-rate]': `%${stats.winRate}`,
      '[data-kpi-active-count]': `${stats.activeCount} açık fırsat`,
      '[data-kpi-closed-summary]': `${stats.wonCount} kazanılan · ${stats.lostCount} kaybedilen`,
    }
    Object.keys(map).forEach((selector) => {
      const el = document.querySelector(selector)
      if (el) el.textContent = map[selector]
    })
  }

  async function persistStageChange(leadId, targetStage, extra = {}) {
    const res = await fetch(`/crm/${leadId}/stage`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-CSRF-TOKEN': getCsrfToken(),
      },
      body: JSON.stringify({ stage: targetStage, ...extra }),
    })
    if (!res.ok) {
      throw new Error('Aşama güncellenemedi.')
    }
    return res.json()
  }

  function initCrmKanban() {
    const board = document.getElementById('crm-kanban-board')
    if (!board || board.dataset.crmInit === '1') return
    if (typeof window.Sortable !== 'function') return
    board.dataset.crmInit = '1'

    const lostModal = document.getElementById('crm-lost-modal')
    const lostForm = document.getElementById('crm-lost-form')
    const lostCancelBtn = document.getElementById('crm-lost-cancel')
    let pendingLostMove = null

    function closeLostModal(revert = false) {
      if (lostModal) lostModal.classList.add('hidden')
      if (revert && pendingLostMove) {
        const { cardEl, fromList } = pendingLostMove
        if (fromList && cardEl) fromList.appendChild(cardEl)
        recalculateColumnHeaders()
      }
      pendingLostMove = null
    }

    if (lostCancelBtn && !lostCancelBtn.dataset.bound) {
      lostCancelBtn.dataset.bound = '1'
      lostCancelBtn.addEventListener('click', () => closeLostModal(true))
    }

    if (lostForm && !lostForm.dataset.bound) {
      lostForm.dataset.bound = '1'
      lostForm.addEventListener('submit', async (e) => {
        e.preventDefault()
        if (!pendingLostMove) return
        const { leadId, targetStage, cardEl } = pendingLostMove
        const reasonIdEl = lostForm.querySelector('[name="lost_reason_id"]')
        const noteEl = lostForm.querySelector('[name="lost_note"]')
        try {
          const data = await persistStageChange(leadId, targetStage, {
            lost_reason_id: reasonIdEl ? reasonIdEl.value : '',
            lost_note: noteEl ? noteEl.value : '',
          })
          const probEl = cardEl.querySelector('[data-card-prob]')
          if (probEl) probEl.textContent = `%${data.probability}`
          recalculateColumnHeaders()
          updateTopKpis(data.stats)
          showToast('info', 'Fırsat kapatıldı', 'Kayıp nedeni kaydedildi.')
          closeLostModal(false)
          lostForm.reset()
        } catch (err) {
          showToast('error', 'Hata', err.message || 'İşlem başarısız.')
          closeLostModal(true)
        }
      })
    }

    board.querySelectorAll('.crm-kanban-list').forEach((listEl) => {
      new window.Sortable(listEl, {
        group: 'crm-pipeline-v2',
        animation: 150,
        ghostClass: 'crm-kanban-ghost',
        draggable: '.crm-kanban-card',
        onEnd: async function (evt) {
          if (evt.from === evt.to) return
          const cardEl = evt.item
          const leadId = cardEl.dataset.leadId
          const targetStage = evt.to.dataset.stageSlug
          const isLostStage = evt.to.dataset.isLost === 'true'
          const stageName = evt.to.dataset.stageName || targetStage

          if (isLostStage && lostModal) {
            pendingLostMove = { leadId, targetStage, cardEl, fromList: evt.from }
            const titleEl = document.getElementById('crm-lost-lead-title')
            if (titleEl) titleEl.textContent = cardEl.dataset.leadName || ''
            lostModal.classList.remove('hidden')
            return
          }

          try {
            const data = await persistStageChange(leadId, targetStage)
            const probEl = cardEl.querySelector('[data-card-prob]')
            if (probEl) probEl.textContent = `%${data.probability}`
            recalculateColumnHeaders()
            updateTopKpis(data.stats)
            showToast('success', 'Aşama güncellendi', `Fırsat "${stageName}" aşamasına taşındı.`)
          } catch (err) {
            evt.from.appendChild(cardEl)
            recalculateColumnHeaders()
            showToast('error', 'Hata', err.message || 'Aşama güncellenemedi.')
          }
        },
      })
    })
  }

  document.addEventListener('DOMContentLoaded', initCrmKanban)
  document.addEventListener('turbo:load', initCrmKanban)
})()
