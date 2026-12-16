/**
 * Turbo Drive lifecycle hooks — loading UX, theme/sidebar sync, record form init on turbo:load.
 *
 * Extracted verbatim from the legacy resources/js/app.js.
 */
import { initFluentRecordForms } from '../modules/record_form.js'
import { applyDensity } from '../lib/zoom.js'

export function installTurboHooks(Alpine) {
  // Otomatik yoğunluk pencere genişliği değişince yeniden uygulanır.
  let densityTimer
  window.addEventListener('resize', () => {
    clearTimeout(densityTimer)
    densityTimer = setTimeout(() => applyDensity(localStorage.getItem('atlas_density') || 'auto'), 150)
  })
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
    // Keep dark mode, no-motion & sidebar state synced across Turbo visits
    try {
      const isDark = localStorage.getItem('atlas_theme') === 'dark'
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
        Alpine.store('ui').recordVisit(window.location.pathname, document.title)
      }
      if (Alpine.store('workspaceTabs')) {
        Alpine.store('workspaceTabs').syncCurrent()
      }
    } catch (_) {}
  })
}
