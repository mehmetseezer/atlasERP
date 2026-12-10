/* ============================================================================
   Atlas ERP — Enterprise Product Hub Client Helpers
   Self-contained module script served via /addon-assets/product/product.js
   ============================================================================ */
;(function () {
  function initProductHelpers() {
    // Auto-calculate margin preview in Quick Create Drawer if present
    const form = document.getElementById('prod-quick-create-form')
    if (!form || form.dataset.bound === '1') return
    form.dataset.bound = '1'

    const priceInput = form.querySelector('[name="price"]')
    const costInput = form.querySelector('[name="cost"]')
    const marginOut = document.getElementById('prod-quick-margin-preview')
    if (!priceInput || !costInput || !marginOut) return

    function updateMargin() {
      const p = Number.parseFloat(priceInput.value) || 0
      const c = Number.parseFloat(costInput.value) || 0
      if (p <= 0) {
        marginOut.textContent = '%0.0'
        return
      }
      const pct = (((p - c) / p) * 100).toFixed(1)
      marginOut.textContent = `%${pct}`
    }

    priceInput.addEventListener('input', updateMargin)
    costInput.addEventListener('input', updateMargin)
  }

  document.addEventListener('DOMContentLoaded', initProductHelpers)
  document.addEventListener('turbo:load', initProductHelpers)
})()
