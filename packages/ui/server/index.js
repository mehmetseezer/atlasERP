/**
 * @atlas/ui — server-side integration for the host app's Edge instance.
 *
 *   import edge from 'edge.js'
 *   import { mountUi } from '@atlas/ui/server'
 *   mountUi(edge)   // → @!component('ui::components/button', { text: 'Kaydet' })
 *
 * Mounts packages/ui/views as the `ui` disk and registers the pure view helpers the
 * partials call (icon resolution, pagination/export URLs). App-shell data such as
 * sidebarMenus, activeAddons or resolvePageTitle stays the host's responsibility
 * (see registry.json → components.layout.requiresContext).
 */
import { fileURLToPath } from 'node:url'
import { resolveIcon } from './icon_resolver.js'
import { buildExportUrl, buildPaginationUrl, getPaginationPages } from './pagination.js'

export const UI_DISK = 'ui'
export const uiViewsPath = fileURLToPath(new URL('../views', import.meta.url))

export const uiViewGlobals = {
  resolveIcon,
  paginationUrl: buildPaginationUrl,
  paginationPages: getPaginationPages,
  exportUrl: buildExportUrl,
}

/**
 * @param {{ mount: (disk: string, path: string) => unknown, global: (key: string, value: unknown) => unknown }} edge
 */
export function mountUi(edge) {
  edge.mount(UI_DISK, uiViewsPath)
  for (const [key, value] of Object.entries(uiViewGlobals)) {
    edge.global(key, value)
  }
  return edge
}

export { resolveIcon, buildExportUrl, buildPaginationUrl, getPaginationPages }
