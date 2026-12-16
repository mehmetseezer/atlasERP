/**
 * Atlas ERP — Microsoft Fluent 2 / Dynamics 365 Multisession Workspace Tabs
 *
 * Allows users to pin and switch instantaneously between multiple ERP pages
 * (like Excel sheets / Dynamics 365 Session Tabs) powered by Turbo Drive.
 */

const STORAGE_KEY_PREFIX = 'atlas_workspace_tabs'
const MAX_TABS = 8

function getScopedStorageKey() {
  const meta = document.querySelector('meta[name="atlas-user-scope"]')
  const scope = meta && meta.content ? meta.content.trim() : 'guest:default'
  return `${STORAGE_KEY_PREFIX}_${scope || 'guest:default'}`
}

function readStoredTabs() {
  try {
    const raw = localStorage.getItem(getScopedStorageKey())
    const parsed = JSON.parse(raw || '[]')
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((t) => t && typeof t.route === 'string' && t.route.startsWith('/'))
      .slice(0, MAX_TABS)
  } catch (_) {
    return []
  }
}

function saveStoredTabs(tabs) {
  try {
    localStorage.setItem(getScopedStorageKey(), JSON.stringify(tabs.slice(0, MAX_TABS)))
  } catch (_) {}
}

function cleanPageTitle(rawTitle, route) {
  const cleaned = String(rawTitle || '')
    .replace(/\s*[—–-]\s*Atlas ERP\s*$/i, '')
    .trim()
  if (cleaned) return cleaned
  if (route === '/') return 'Kontrol Paneli'
  return route
}

function resolveIconForRoute(route) {
  try {
    const menuEl = document.getElementById('atlas-menus')
    if (menuEl && menuEl.textContent) {
      const items = JSON.parse(menuEl.textContent)
      if (Array.isArray(items)) {
        const exact = items.find((i) => i.route === route)
        if (exact && exact.icon && exact.icon.startsWith('ti ')) return exact.icon
        const prefix = items.find(
          (i) => i.route && i.route !== '/' && route.startsWith(i.route + '/')
        )
        if (prefix && prefix.icon && prefix.icon.startsWith('ti ')) return prefix.icon
      }
    }
  } catch (_) {}
  if (route === '/') return 'ti ti-home'
  if (route.startsWith('/crm')) return 'ti ti-target-arrow'
  if (route.startsWith('/sales')) return 'ti ti-shopping-cart'
  if (route.startsWith('/purchase')) return 'ti ti-truck-delivery'
  if (route.startsWith('/contacts')) return 'ti ti-address-book'
  if (route.startsWith('/product')) return 'ti ti-box'
  if (route.startsWith('/discuss')) return 'ti ti-messages'
  if (route.startsWith('/invoicing')) return 'ti ti-receipt-2'
  if (route.startsWith('/stock')) return 'ti ti-building-warehouse'
  if (route.startsWith('/project')) return 'ti ti-subtask'
  if (route.startsWith('/hr')) return 'ti ti-users-group'
  if (route.startsWith('/mrp')) return 'ti ti-building-factory'
  if (route.startsWith('/quality')) return 'ti ti-rosette-discount-check'
  if (route.startsWith('/helpdesk')) return 'ti ti-headset'
  return 'ti ti-file-description'
}

/**
 * Resolves the specific, human-readable title for the active page.
 * For record detail pages (e.g. /product/12, /contacts/5, /purchase/3), reads the
 * actual page_header <h1> title instead of the generic module title ("Ürünler").
 */
function resolveCurrentPageTitle(route) {
  const h1 = document.querySelector('#main-content h1')
  const headingText = h1
    ? String(h1.textContent || '')
        .replace(/\s+/g, ' ')
        .trim()
    : ''
  if (headingText && headingText.length >= 2) {
    return headingText
  }
  return cleanPageTitle(document.title, route)
}

function navigateTurbo(route) {
  if (!route) return
  if (window.Turbo && typeof window.Turbo.visit === 'function') {
    window.Turbo.visit(route)
  } else {
    window.location.href = route
  }
}

export function initWorkspaceTabs(Alpine) {
  Alpine.store('workspaceTabs', {
    tabs: readStoredTabs(),
    scopeKey: getScopedStorageKey(),
    currentRoute: window.location.pathname,
    currentTitle: resolveCurrentPageTitle(window.location.pathname),

    syncCurrent() {
      const nextScope = getScopedStorageKey()
      if (nextScope !== this.scopeKey) {
        this.scopeKey = nextScope
        this.tabs = readStoredTabs()
      }
      const route = window.location.pathname
      const title = resolveCurrentPageTitle(route)
      this.currentRoute = route
      this.currentTitle = title

      // Update title/icon if this route is already pinned
      const existing = this.tabs.find((t) => t.route === route)
      if (existing) {
        const icon = resolveIconForRoute(route)
        if (existing.title !== title || existing.icon !== icon) {
          existing.title = title
          existing.icon = icon
          saveStoredTabs(this.tabs)
        }
      }
    },

    isPinned(route) {
      const target = route || this.currentRoute
      return this.tabs.some((t) => t.route === target)
    },

    get hasTabs() {
      return this.tabs.length > 0
    },

    pinCurrent() {
      const route = this.currentRoute || window.location.pathname
      if (!route || route === '/login' || route === '/signup') return
      if (this.isPinned(route)) return

      const title = resolveCurrentPageTitle(route)
      const icon = resolveIconForRoute(route)
      const next = [...this.tabs, { route, title, icon }].slice(-MAX_TABS)
      this.tabs = next
      saveStoredTabs(this.tabs)
    },

    togglePinCurrent() {
      const route = this.currentRoute || window.location.pathname
      if (this.isPinned(route)) {
        this.closeTab(route, false)
      } else {
        this.pinCurrent()
      }
    },

    openTab(route, title, icon) {
      if (!route || !route.startsWith('/')) return
      if (!this.isPinned(route)) {
        const resolvedTitle = cleanPageTitle(title, route)
        const resolvedIcon = icon || resolveIconForRoute(route)
        this.tabs = [...this.tabs, { route, title: resolvedTitle, icon: resolvedIcon }].slice(
          -MAX_TABS
        )
        saveStoredTabs(this.tabs)
      }
      if (route !== window.location.pathname) {
        navigateTurbo(route)
      }
    },

    switchTo(route) {
      if (!route || route === window.location.pathname) return
      navigateTurbo(route)
    },

    closeTab(route, navigateNeighbor = true) {
      const idx = this.tabs.findIndex((t) => t.route === route)
      if (idx === -1) return
      const next = this.tabs.filter((t) => t.route !== route)
      this.tabs = next
      saveStoredTabs(this.tabs)

      if (navigateNeighbor && route === this.currentRoute && next.length > 0) {
        const fallback = next[Math.min(idx, next.length - 1)]
        if (fallback) navigateTurbo(fallback.route)
      }
    },

    closeOthers() {
      const route = this.currentRoute
      const current = this.tabs.find((t) => t.route === route)
      this.tabs = current ? [current] : []
      saveStoredTabs(this.tabs)
    },

    closeAll() {
      this.tabs = []
      saveStoredTabs([])
    },
  })

  // Keyboard shortcuts: Alt+T (pin/unpin current page), Alt+1..8 (switch tabs)
  if (!window.__atlasWorkspaceTabsBound) {
    window.__atlasWorkspaceTabsBound = true

    document.addEventListener('keydown', (e) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return
      const tag = (e.target && e.target.tagName) || ''
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return

      const store = Alpine.store('workspaceTabs')
      if (!store) return

      if (e.key.toLowerCase() === 't') {
        e.preventDefault()
        store.togglePinCurrent()
        return
      }

      if (/^[1-8]$/.test(e.key)) {
        const idx = Number.parseInt(e.key, 10) - 1
        if (store.tabs[idx]) {
          e.preventDefault()
          store.switchTo(store.tabs[idx].route)
        }
      }
    })

    // Middle-click on internal navigation links opens & pins them in Workspace Tabs
    document.addEventListener('auxclick', (e) => {
      if (e.button !== 1) return
      const anchor =
        e.target && e.target.closest ? e.target.closest('aside a[href], nav a[href]') : null
      if (!anchor) return
      const href = anchor.getAttribute('href')
      if (!href || !href.startsWith('/') || href.startsWith('//')) return
      e.preventDefault()
      const label = (anchor.textContent || '').trim()
      const iconEl = anchor.querySelector('i.ti')
      const icon = iconEl ? iconEl.className : undefined
      Alpine.store('workspaceTabs').openTab(href, label, icon)
    })
  }
}
