/**
 * Alpine.data('topbarSearch') — topbar dropdown page search.
 *
 * Extracted verbatim from the legacy resources/js/app.js.
 */

export function registerTopbarSearch(Alpine) {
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
          return this.allItems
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
}
