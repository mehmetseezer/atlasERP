/**
 * Global POST form double-submit guard + wait UX.
 *
 * Extracted verbatim from the legacy resources/js/app.js.
 */
import { __ } from '../lib/i18n.js'

function restore(btn) {
  if (!btn || !('originalOpacity' in btn.dataset)) return
  btn.style.opacity = btn.dataset.originalOpacity || ''
  btn.style.pointerEvents = ''
  btn.removeAttribute('aria-busy')
  delete btn.dataset.originalOpacity
}

export function installSubmitGuard(Alpine) {
  // Turbo Stream yanıtları turbo:load tetiklemez; gönderim bitince bekleme göstergesini hemen kapat.
  document.addEventListener('turbo:submit-end', (event) => {
    Alpine.store('loading').stop()
    const form = event.target
    if (form instanceof HTMLFormElement) {
      form.querySelectorAll('button[type="submit"]').forEach(restore)
    }
  })

  document.addEventListener('submit', (event) => {
    const form = event.target
    if (!(form instanceof HTMLFormElement)) return
    if (form.method.toUpperCase() !== 'POST') return
    // Ekranda sürekli yenilenen çizim (sayfa tasarımı) kayıt değildir.
    if (event.defaultPrevented || 'noGuard' in form.dataset) return

    Alpine.store('loading').start(__('Değişiklikler kaydediliyor…'))

    const submitBtn =
      (event.submitter instanceof HTMLButtonElement && event.submitter) ||
      form.querySelector('button[type="submit"]')
    if (!submitBtn || submitBtn.disabled) return

    submitBtn.dataset.originalOpacity = submitBtn.style.opacity || ''
    submitBtn.style.opacity = '0.7'
    submitBtn.setAttribute('aria-busy', 'true')
    submitBtn.style.pointerEvents = 'none'
    // Turbo dışı gönderimler için güvenlik ağı
    setTimeout(() => {
      restore(submitBtn)
      Alpine.store('loading').stop()
    }, 6000)
  })
}
