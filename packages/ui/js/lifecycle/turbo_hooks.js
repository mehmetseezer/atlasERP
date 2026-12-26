/**
 * Turbo Drive lifecycle hooks — loading UX, theme/sidebar sync, record form init on turbo:load.
 *
 * Extracted verbatim from the legacy resources/js/app.js.
 */
import { composeTitle, pageHeading } from '../lib/page_heading.js'
import { initFluentRecordForms } from '../modules/record_form.js'

export function installTurboHooks(Alpine) {
  document.addEventListener('turbo:visit', () => {
    Alpine.store('ui').isMobileOpen = false
    Alpine.store('loading').start('Sayfa yükleniyor…')
  })

  document.addEventListener('turbo:fetch-request-error', () => {
    Alpine.store('loading').stop()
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
