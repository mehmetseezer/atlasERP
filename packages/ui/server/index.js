/**
 * @atlas/ui — server-side integration for the host app's Edge instance.
 *
 *   import edge from 'edge.js'
 *   import { mountUi } from '@atlas/ui/server'
 *   mountUi(edge, { translate: __ })   // → @!component('ui::components/button', { text: 'Kaydet' })
 *
 * Mounts packages/ui/views as the `ui` disk and registers the pure view helpers the
 * partials call (icon resolution, pagination/export URLs). App-shell data such as
 * sidebarMenus, activeAddons or resolvePageTitle stays the host's responsibility
 * (see registry.json → components.layout.requiresContext).
 */
import { fileURLToPath } from 'node:url'
import { resolveIcon } from './icon_resolver.js'
import { markTemplate } from './template_text.js'
import { buildExportUrl, buildPaginationUrl, getPaginationPages } from './pagination.js'

export const UI_DISK = 'ui'
export const uiViewsPath = fileURLToPath(new URL('../views', import.meta.url))

export const uiViewGlobals = {
  resolveIcon,
  paginationUrl: buildPaginationUrl,
  paginationPages: getPaginationPages,
  exportUrl: buildExportUrl,
}

/** @type {Map<string, string>} */
const marked = new Map()
/**
 * Geliştirmede ve testte Edge şablonu her gösterimde yeniden derler; aynı içerik bir kez çözümlenir.
 * @param {string} raw
 */
function markOnce(raw) {
  let text = marked.get(raw)
  if (text === undefined) {
    if (marked.size > 5000) marked.clear()
    marked.set(raw, (text = markTemplate(raw)))
  }
  return text
}

/** Host'un biçimleri verilmezse Türkçe düzen kullanılır (ADR-0065). */
const DEFAULT_FORMATS = {
  numberLocale: () => 'tr-TR',
  amountText: (/** @type {string} */ value) => Number(value).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  decimalText: (/** @type {string} */ value) => value.replace('.', ','),
  dateText: (/** @type {string | null | undefined} */ iso) => String(iso ?? '').slice(0, 10).split('-').reverse().join('.'),
  dateTimeText: (/** @type {Date | string} */ at) => new Date(at).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' }),
  datePlaceholder: () => 'GG.AA.YYYY',
  displayFormat: () => ({ number: 'tr-TR', date: 'dmy.' }),
}

/**
 * @param {{ mount: (disk: string, path: string) => unknown, global: (key: string, value: unknown) => unknown, processor?: any }} edge
 * @param {{ translate?: (text: string, params?: Record<string, unknown>) => string, stored?: (text: string) => string, locale?: () => string, formats?: Record<string, (...args: any[]) => unknown> }} [options]
 */
export function mountUi(edge, options = {}) {
  edge.mount(UI_DISK, uiViewsPath)
  // Sabit metinler derlenirken çeviri çağrısına çevrilir (ADR-0064); şablonlar düz metinle yazılır.
  edge.processor?.process('raw', ({ raw }) => markOnce(raw))
  const translate = options.translate ?? ((text) => text)
  edge.global('__', translate)
  edge.global('__js', (text) => `'${translate(text).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`)
  // Saklanmış ya da başka istekten gelen metin (flash iletisi) okuyanın dilinde gösterilir.
  edge.global('storedText', options.stored ?? ((text) => text))
  edge.global('locale', options.locale ?? (() => 'tr'))
  for (const [key, value] of Object.entries({ ...DEFAULT_FORMATS, ...options.formats })) edge.global(key, value)
  for (const [key, value] of Object.entries(uiViewGlobals)) {
    edge.global(key, value)
  }
  return edge
}

export { markTemplate, templateMessages } from './template_text.js'
export { isUiText, placeholderName, quote, TECHNICAL_PROPS, TEXT_PROPS } from './ui_text.js'
export { resolveIcon, buildExportUrl, buildPaginationUrl, getPaginationPages }
