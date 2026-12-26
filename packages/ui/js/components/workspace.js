/**
 * Çalışma alanının sekmeli listeleri: '#liste' adresli kutucuk ya da sayfa adresi o sekmeyi açar.
 */
export function registerWorkspace(Alpine) {
  Alpine.data('axWorkspace', (first) => ({
    list: first,
    init() {
      this.show(location.hash.slice(1))
    },
    has(id) {
      return Boolean(id) && Array.from(this.$root.querySelectorAll('[role="tabpanel"]')).some((p) => p.dataset.list === id)
    },
    show(id) {
      if (!this.has(id)) return false
      this.list = id
      return true
    },
    openList(event) {
      const link = event.target instanceof Element ? event.target.closest('.ax-tiles a[href^="#"]') : null
      if (!link || !this.show(link.getAttribute('href').slice(1))) return
      event.preventDefault()
      this.$refs.lists.scrollIntoView({ block: 'nearest' })
    },
  }))
}
