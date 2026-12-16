/**
 * Alpine.store('ui') — sidebar, theme, motion, navigation mode, favorites and recents.
 *
 * Extracted verbatim from the legacy resources/js/app.js.
 */
import { getAtlasUserScope, readScopedJson, writeScopedJson } from '../lib/storage_scope.js'
import { resolveMenuMeta } from '../lib/menu_meta.js'
import { applyDensity } from '../lib/zoom.js'

export function registerUiStore(Alpine) {
  Alpine.store('ui', {
    isCollapsed: localStorage.getItem('atlas_sidebar_collapsed') === 'true',
    isDark: document.documentElement.classList.contains('dark'),
    noMotion: localStorage.getItem('atlas_no_motion') === 'true',
    density: localStorage.getItem('atlas_density') || 'auto',
    isMobileOpen: false,
    isMobileSearchOpen: false,
    isAppDrawerOpen: false,
    navMode: localStorage.getItem('atlas_nav_mode') || 'scoped',
    userScope: getAtlasUserScope(),
    currentPath: window.location.pathname,
    favorites: readScopedJson('atlas_favorites', []),
    recents: readScopedJson('atlas_recents', []),
    syncUserScope() {
      const nextScope = getAtlasUserScope()
      this.currentPath = window.location.pathname
      if (nextScope !== this.userScope) {
        this.userScope = nextScope
        this.favorites = readScopedJson('atlas_favorites', [])
        this.recents = readScopedJson('atlas_recents', [])
      }
    },
    isFavorite(route) {
      return this.favorites.some((f) => f.route === route)
    },
    toggleFavorite(route, name, icon, moduleName) {
      if (!route) return
      if (this.isFavorite(route)) {
        this.favorites = this.favorites.filter((f) => f.route !== route)
      } else {
        const meta = resolveMenuMeta(route)
        const cleanName = (name || route).replace(/\s*[—–-]\s*Atlas ERP\s*$/i, '').trim()
        this.favorites = [
          {
            route,
            name: cleanName || route,
            icon: icon && icon.startsWith('ti ') ? icon : meta.icon,
            module: moduleName || meta.module || '',
          },
          ...this.favorites,
        ].slice(0, 10)
      }
      writeScopedJson('atlas_favorites', this.favorites)
    },
    removeFavorite(route) {
      if (!route) return
      this.favorites = this.favorites.filter((f) => f.route !== route)
      writeScopedJson('atlas_favorites', this.favorites)
    },
    recordVisit(route, name) {
      if (!route || route === '/' || route === '/login' || route === '/signup') return
      const meta = resolveMenuMeta(route)
      const rawClean = (name || route).replace(/\s*[—–-]\s*Atlas ERP\s*$/i, '').trim()
      const displayName = meta.label || rawClean || route
      this.recents = [
        {
          route,
          name: displayName,
          icon: meta.icon,
          module: meta.module || '',
          visitedAt: Date.now(),
        },
        ...this.recents.filter((r) => r.route !== route),
      ].slice(0, 8)
      writeScopedJson('atlas_recents', this.recents)
    },
    removeRecent(route) {
      if (!route) return
      this.recents = this.recents.filter((r) => r.route !== route)
      writeScopedJson('atlas_recents', this.recents)
    },
    clearRecents() {
      this.recents = []
      writeScopedJson('atlas_recents', [])
    },
    toggleNoMotion() {
      this.noMotion = !this.noMotion
      if (this.noMotion) {
        document.documentElement.classList.add('no-motion')
        try {
          localStorage.setItem('atlas_no_motion', 'true')
        } catch (_) {}
      } else {
        document.documentElement.classList.remove('no-motion')
        try {
          localStorage.setItem('atlas_no_motion', 'false')
        } catch (_) {}
      }
    },
    setDensity(value) {
      this.density = value
      try {
        localStorage.setItem('atlas_density', value)
      } catch (_) {}
      applyDensity(value)
    },
    toggleTheme() {
      this.isDark = !this.isDark
      if (this.isDark) {
        document.documentElement.classList.add('dark')
        try {
          localStorage.setItem('atlas_theme', 'dark')
        } catch (_) {}
      } else {
        document.documentElement.classList.remove('dark')
        try {
          localStorage.setItem('atlas_theme', 'light')
        } catch (_) {}
      }
    },
    toggleSidebar() {
      this.isCollapsed = !this.isCollapsed
      if (this.isCollapsed) {
        document.documentElement.classList.add('sidebar-collapsed')
        try {
          localStorage.setItem('atlas_sidebar_collapsed', 'true')
        } catch (_) {}
      } else {
        document.documentElement.classList.remove('sidebar-collapsed')
        try {
          localStorage.setItem('atlas_sidebar_collapsed', 'false')
        } catch (_) {}
      }
    },
    expandSidebar() {
      this.isCollapsed = false
      document.documentElement.classList.remove('sidebar-collapsed')
      try {
        localStorage.setItem('atlas_sidebar_collapsed', 'false')
      } catch (_) {}
    },
    collapseSidebar() {
      this.isCollapsed = true
      document.documentElement.classList.add('sidebar-collapsed')
      try {
        localStorage.setItem('atlas_sidebar_collapsed', 'true')
      } catch (_) {}
    },
    toggleAppDrawer() {
      this.isAppDrawerOpen = !this.isAppDrawerOpen
    },
    setNavMode(mode) {
      this.navMode = mode
      try {
        localStorage.setItem('atlas_nav_mode', mode)
      } catch (_) {}
    },
  })
}
