/**
 * Resolves icon/module/label metadata for a route from the #atlas-menus JSON island.
 *
 * Extracted verbatim from the legacy resources/js/app.js.
 */
import { __ } from '../lib/i18n.js'

export function resolveMenuMeta(route) {
  try {
    const el = document.getElementById('atlas-menus')
    if (el && el.textContent) {
      const items = JSON.parse(el.textContent)
      if (Array.isArray(items)) {
        const exact = items.find((i) => i.route === route)
        if (exact) {
          return {
            icon:
              exact.icon && exact.icon.startsWith('ti ') ? exact.icon : 'ti ti-file-description',
            module: exact.module || '',
            label: exact.name || '',
          }
        }
        const prefix = items.find(
          (i) => i.route && i.route !== '/' && route.startsWith(i.route + '/')
        )
        if (prefix) {
          return {
            icon:
              prefix.icon && prefix.icon.startsWith('ti ') ? prefix.icon : 'ti ti-file-description',
            module: prefix.module || '',
            label: '',
          }
        }
      }
    }
  } catch (_) {}
  if (route === '/')
    return { icon: 'ti ti-layout-dashboard', module: __('Genel Bakış'), label: __('Kontrol Paneli') }
  return { icon: 'ti ti-file-description', module: '', label: '' }
}
