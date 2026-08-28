import '@hotwired/turbo'
import Alpine from 'alpinejs'

window.Alpine = Alpine

// ─── Global UI Store ────────────────────────────────────────────────────────
Alpine.store('ui', {
  isCollapsed: false,
  isMobileOpen: false,
})

// ─── Toast Notification Store ───────────────────────────────────────────────
Alpine.store('toasts', {
  items: [],
  add({ type = 'info', title = '', message = '', duration = 4500 }) {
    const id = Date.now() + Math.random().toString(36).substring(2, 9)
    const toast = { id, type, title, message, duration }
    this.items.push(toast)

    if (duration > 0) {
      setTimeout(() => {
        this.remove(id)
      }, duration)
    }
  },
  remove(id) {
    this.items = this.items.filter((t) => t.id !== id)
  },
  clear() {
    this.items = []
  },
})

// Global JS Helper: window.Atlas.toast
window.Atlas = window.Atlas || {}
window.Atlas.toast = {
  show: (message, opts = {}) => Alpine.store('toasts').add({ message, ...opts }),
  success: (message, title = 'İşlem Başarılı', opts = {}) =>
    Alpine.store('toasts').add({ type: 'success', title, message, ...opts }),
  error: (message, title = 'Hata Oluştu', opts = {}) =>
    Alpine.store('toasts').add({ type: 'error', title, message, ...opts }),
  warning: (message, title = 'Dikkat', opts = {}) =>
    Alpine.store('toasts').add({ type: 'warning', title, message, ...opts }),
  info: (message, title = 'Bilgilendirme', opts = {}) =>
    Alpine.store('toasts').add({ type: 'info', title, message, ...opts }),
}

// Global Event listener for custom event dispatching
window.addEventListener('atlas:toast', (e) => {
  if (e.detail) {
    Alpine.store('toasts').add(e.detail)
  }
})

// ─── Topbar Dynamic Dropdown Search Component ─────────────────────────────
Alpine.data('topbarSearch', function () {
  return {
    query: '',
    isOpen: false,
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
      if (!q) {
        return this.allItems.slice(0, 6)
      }
      return this.allItems.filter(
        (item) =>
          item.name.toLowerCase().includes(q) ||
          (item.parent && item.parent.toLowerCase().includes(q)) ||
          (item.route && item.route.toLowerCase().includes(q))
      )
    },

    open() {
      this.isOpen = true
    },

    close() {
      this.isOpen = false
      this.selectedIndex = -1
    },

    navigate(route) {
      if (!route) return
      this.close()
      this.query = ''
      window.Turbo.visit(route)
    },

    handleKeydown(e) {
      if (!this.isOpen) {
        if (e.key === 'ArrowDown') {
          this.open()
        }
        return
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault()
        this.selectedIndex = Math.min(this.selectedIndex + 1, this.filtered.length - 1)
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        this.selectedIndex = Math.max(this.selectedIndex - 1, -1)
      } else if (e.key === 'Enter' && this.selectedIndex >= 0) {
        e.preventDefault()
        this.navigate(this.filtered[this.selectedIndex]?.route)
      } else if (e.key === 'Escape') {
        this.close()
      }
    },
  }
})

// ─── Turbo Drive Hooks ───────────────────────────────────────────────────────
document.addEventListener('turbo:visit', () => {
  Alpine.store('ui').isMobileOpen = false
})

Alpine.start()
