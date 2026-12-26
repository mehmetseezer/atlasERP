/**
 * Alpine.data('axListFact') — liste sayfasında seçili satırın bilgi kutusu (D365 F&O liste FactBox'ı).
 *
 * Satıra tıklanınca (bağlantı ve düğmeler hariç) ya da ok tuşlarıyla satır seçilir; sağdaki kutu o
 * satırın bilgilerini gösterir. Satır `data-fact` taşıyorsa ({ title, href, items: [{ label, value }] })
 * o kullanılır; taşımıyorsa başlık hücreleri ile satır hücrelerinden otomatik çıkarılır.
 */
export function registerListFactbox(Alpine) {
  Alpine.data('axListFact', function () {
    return {
      sel: null,
      _row: null,
      rows() {
        return Array.from(this.$root.querySelectorAll('.ax-workarea__main table tbody tr')).filter(
          (tr) => tr.querySelector('td') && tr.offsetParent !== null
        )
      },
      init() {
        this.$nextTick(() => this.afterRefresh())
      },
      /** Canlı yenilemede de çağrılır: seçili satır listede duruyorsa seçili kalır. */
      afterRefresh() {
        const rows = this.rows()
        rows.forEach((tr) => {
          if (!tr.hasAttribute('tabindex')) tr.setAttribute('tabindex', '-1')
        })
        if (rows.length) this.select(rows.includes(this._row) ? this._row : rows[0], false)
      },
      read(tr) {
        if (tr.dataset.fact) {
          try {
            return JSON.parse(tr.dataset.fact)
          } catch {
            /* otomatik çıkarıma düş */
          }
        }
        const table = tr.closest('table')
        const heads = table ? Array.from(table.querySelectorAll('thead th')) : []
        const cells = Array.from(tr.children)
        const items = []
        cells.forEach((td, i) => {
          const label = (heads[i]?.innerText || '').trim()
          const value = (td.innerText || '').replace(/\s+/g, ' ').trim()
          if (label && value && !td.querySelector('input[type="checkbox"]')) items.push({ label, value })
        })
        const link = tr.querySelector('a[href]')
        return { title: items[0]?.value || '', href: link ? link.getAttribute('href') : null, items: items.slice(1) }
      },
      select(tr, focus = true) {
        this.rows().forEach((r) => {
          r.classList.toggle('is-selected', r === tr)
          r.setAttribute('aria-selected', r === tr ? 'true' : 'false')
        })
        this._row = tr
        this.sel = this.read(tr)
        if (focus) tr.focus({ preventScroll: false })
      },
      pick(event) {
        if (event.target.closest('a, button, input, select, textarea, label')) return
        const tr = event.target.closest('tbody tr')
        if (tr && this.rows().includes(tr)) this.select(tr)
      },
      move(event, step) {
        const tr = event.target.closest('tbody tr')
        if (!tr) return
        const rows = this.rows()
        const next = rows[rows.indexOf(tr) + step]
        if (next) {
          event.preventDefault()
          this.select(next)
        }
      },
      open(event) {
        const tr = event.target.closest('tbody tr')
        if (tr && this.sel?.href && event.target === tr)
          window.Turbo ? window.Turbo.visit(this.sel.href) : (location.href = this.sel.href)
      },
    }
  })
}
