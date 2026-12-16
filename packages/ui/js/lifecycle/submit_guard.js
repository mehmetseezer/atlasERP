/**
 * Global POST form double-submit guard + wait UX.
 *
 * Extracted verbatim from the legacy resources/js/app.js.
 */

export function installSubmitGuard(Alpine) {
  document.addEventListener('submit', (event) => {
    const form = event.target
    if (!(form instanceof HTMLFormElement)) return
    if (form.method.toUpperCase() !== 'POST') return
    if (event.defaultPrevented) return

    Alpine.store('loading').start('Değişiklikler kaydediliyor…')

    const submitBtn =
      (event.submitter instanceof HTMLButtonElement && event.submitter) ||
      form.querySelector('button[type="submit"]')
    if (!submitBtn || submitBtn.disabled) return

    submitBtn.dataset.originalOpacity = submitBtn.style.opacity || ''
    submitBtn.style.opacity = '0.7'
    submitBtn.style.pointerEvents = 'none'
    setTimeout(() => {
      submitBtn.style.opacity = submitBtn.dataset.originalOpacity || ''
      submitBtn.style.pointerEvents = ''
      Alpine.store('loading').stop()
    }, 6000)
  })
}
