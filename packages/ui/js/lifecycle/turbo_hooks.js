/**
 * Turbo Drive lifecycle hooks — loading UX, theme/sidebar sync, record form init on turbo:load.
 *
 * Extracted verbatim from the legacy resources/js/app.js.
 */
import { __ } from '../lib/i18n.js'
import { composeTitle, pageHeading } from '../lib/page_heading.js'
import { initFluentRecordForms } from '../modules/record_form.js'

export function installTurboHooks(Alpine) {
  // Hatalı form 422 ile yerinde yeniden çizilir; Turbo bunu gezinme saymaz ve turbo:load göndermez. Sayfayı kuran bütün
  // modüller turbo:load dinlediği için burada gönderilir. Sayfa önbelleğe alınmaz: sonucu bir kez gösterilen değer taşıyabilir.
  let visiting = false
  document.addEventListener('turbo:visit', () => (visiting = true))
  document.addEventListener('turbo:load', () => (visiting = false))
  document.addEventListener('turbo:render', ({ detail }) => {
    if (visiting || detail.renderMethod === 'morph') return
    document.querySelector('meta[name="turbo-cache-control"]')?.setAttribute('content', 'no-cache')
    document.dispatchEvent(new CustomEvent('turbo:load', { detail: { url: window.location.href, timing: {} } }))
  })

  document.addEventListener('turbo:visit', () => {
    Alpine.store('ui').isMobileOpen = false
    Alpine.store('loading').start(__('Sayfa yükleniyor…'))
  })

  // Kaydedip aynı sayfaya dönmek geçmişe yeni adım eklemez; "geri" listeye götürür.
  document.addEventListener('turbo:before-fetch-response', ({ target, detail }) => {
    if (!(target instanceof HTMLFormElement) || target.closest('turbo-frame')) return
    const { response } = detail.fetchResponse
    if (response.redirected && new URL(response.url).pathname === window.location.pathname) target.dataset.turboAction = 'replace'
  })

  document.addEventListener('turbo:fetch-request-error', ({ target }) => {
    Alpine.store('loading').stop()
    if (target instanceof HTMLFormElement)
      Alpine.store('toasts').add({
        type: 'error',
        title: __('Sunucuya ulaşılamadı'),
        message: __('Sonuç alınamadı. Bağlantınızı kontrol edin; yeniden göndermeden önce kaydın oluşup oluşmadığına bakın.'),
      })
  })

  document.addEventListener('turbo:load', () => {
    Alpine.store('loading').stop()
    initFluentRecordForms()
    const heading = pageHeading()
    document.title = composeTitle(heading, document.title)
    // Keep dark mode, no-motion & sidebar state synced across Turbo visits
    try {
      // Tema seçilmemişse işletim sisteminin tercihi geçerlidir (layout'taki ilk boyama ile aynı kural).
      const theme = localStorage.getItem('atlas_theme')
      const isDark = theme === 'dark' || (!theme && window.matchMedia('(prefers-color-scheme: dark)').matches)
      const isCollapsed = localStorage.getItem('atlas_sidebar_collapsed') === 'true'
      const noMotion = localStorage.getItem('atlas_no_motion') === 'true'
      document.documentElement.classList.toggle('dark', isDark)
      document.documentElement.classList.toggle('sidebar-collapsed', isCollapsed)
      document.documentElement.classList.toggle('no-motion', noMotion)
      if (Alpine.store('ui')) {
        Alpine.store('ui').isDark = isDark
        Alpine.store('ui').isCollapsed = isCollapsed
        Alpine.store('ui').noMotion = noMotion
        Alpine.store('ui').syncUserScope()
        Alpine.store('ui').recordVisit(window.location.pathname, heading || document.title)
      }
      if (Alpine.store('workspaceTabs')) {
        Alpine.store('workspaceTabs').syncCurrent()
      }
    } catch (_) {}
  })
}
