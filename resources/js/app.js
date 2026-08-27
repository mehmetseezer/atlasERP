import '@hotwired/turbo'
import Alpine from 'alpinejs'

// ─── Global UI Store ────────────────────────────────────────────────────────
// Alpine stores survive Turbo Drive page swaps because JS is not re-executed.
// isCollapsed / isMobileOpen / searchOpen persist across navigations.
Alpine.store('ui', {
  isCollapsed: false,
  isMobileOpen: false,
  searchOpen: false,
})

// ─── Turbo Drive Hooks ───────────────────────────────────────────────────────
// Close mobile menu and search palette on every navigation
document.addEventListener('turbo:visit', () => {
  Alpine.store('ui').isMobileOpen = false
  Alpine.store('ui').searchOpen = false
})

// ─── Command Palette ─────────────────────────────────────────────────────────
Alpine.data('commandPalette', function () {
  return {
    query: '',
    selectedIndex: -1,

    get allItems() {
      try {
        const el = document.getElementById('atlas-menus')
        return JSON.parse(el ? el.textContent : '[]')
      } catch {
        return []
      }
    },

    get filtered() {
      const q = this.query.toLowerCase().trim()
      if (!q) return this.allItems
      return this.allItems.filter(
        (item) =>
          item.name.toLowerCase().includes(q) ||
          (item.parent && item.parent.toLowerCase().includes(q)) ||
          (item.route && item.route.toLowerCase().includes(q))
      )
    },

    navigate(route) {
      if (!route) return
      this.$store.ui.searchOpen = false
      window.Turbo.visit(route)
    },

    handleKeydown(e) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        this.selectedIndex = Math.min(this.selectedIndex + 1, this.filtered.length - 1)
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        this.selectedIndex = Math.max(this.selectedIndex - 1, -1)
      } else if (e.key === 'Enter' && this.selectedIndex >= 0) {
        this.navigate(this.filtered[this.selectedIndex]?.route)
      }
    },

    init() {
      this.$watch('$store.ui.searchOpen', (open) => {
        if (open) {
          this.query = ''
          this.selectedIndex = -1
          this.$nextTick(() => this.$refs.searchInput?.focus())
        }
      })
    },
  }
})

// ─── Flash Alert Component ───────────────────────────────────────────────────
Alpine.data('alert', function () {
  return {
    isVisible: false,
    dismiss() {
      this.isVisible = false
    },
    init() {
      setTimeout(() => {
        this.isVisible = true
      }, 80)
      setTimeout(() => {
        this.dismiss()
      }, 5000)
    },
  }
})

Alpine.start()
