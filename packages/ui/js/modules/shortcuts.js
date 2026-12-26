/**
 * Genel klavye kısayolları. Liste ui::partials/shortcuts_dialog içindedir; "?" ile açılır.
 *   Ctrl+S kaydet · Alt+N yeni kayıt · / listede ara · ? kısayollar
 * (Alt+T ve Alt+1…8 çalışma sekmelerinindir: workspace_tabs.js)
 */
const TYPING = 'input, textarea, select, [contenteditable]'

/** Basılan tuşun kısayolu; yoksa null. `typing`: odak bir yazı alanında. */
export function shortcutFor(event, typing) {
  const ctrl = event.ctrlKey || event.metaKey
  if (ctrl && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 's') return 'save'
  if (typing || ctrl) return null
  // Mac'te Alt+N harf yerine aksan üretir; tuşun yeri okunur.
  if (event.altKey) return event.code === 'KeyN' ? 'new' : null
  return { '/': 'search', '?': 'help' }[event.key] ?? null
}

const visible = (el) => (el && el.offsetParent !== null ? el : null)
const TARGETS = {
  save: () => document.querySelector('#main-content .ax-apane__icon[type="submit"]'),
  new: () => document.querySelector('#main-content .ax-apane__cmds a.ax-btn--primary[href]'),
  search: () => visible(document.querySelector('#main-content .ax-qf input[name="q"]')),
}

export function installShortcuts() {
  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.isComposing) return
    const action = shortcutFor(event, Boolean(event.target.closest?.(TYPING)))
    if (!action) return
    if (action !== 'save' && document.querySelector('.ax-dialog-wrap:not([style*="display: none"])')) return
    if (action === 'help') {
      event.preventDefault()
      window.dispatchEvent(new CustomEvent('open-modal', { detail: 'ax-shortcuts' }))
      return
    }
    const target = TARGETS[action]()
    if (!target) return
    event.preventDefault()
    if (action === 'search') target.select()
    else target.click()
  })
}
