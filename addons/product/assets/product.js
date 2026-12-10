;(function () {
  function bindQuickCreateMargin() {
    const form = document.getElementById('prod-quick-create-form')
    if (!form || form.dataset.marginBound === '1') return
    form.dataset.marginBound = '1'

    const priceInput = form.querySelector('input[name="price"]')
    const costInput = form.querySelector('input[name="cost"]')
    const preview = form.querySelector('[data-prod-margin-preview]')
    if (!priceInput || !costInput || !preview) return

    const update = () => {
      const p = Number(priceInput.value) || 0
      const c = Number(costInput.value) || 0
      const pct = p > 0 ? Math.round(((p - c) / p) * 100) : 0
      preview.textContent = `%${pct}`
    }

    priceInput.addEventListener('input', update)
    costInput.addEventListener('input', update)
    update()
  }

  document.addEventListener('DOMContentLoaded', bindQuickCreateMargin)
  document.addEventListener('turbo:load', bindQuickCreateMargin)
})()
