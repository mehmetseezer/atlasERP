/**
 * Alpine.data('axLineRows') — satırlı belge formu (module builder'ın ürettiği _lines.edge).
 * "Satır ekle" boş satır şablonunu (x-ref="blank") sıradaki numarayla kopyalar; alan adları l<sıra>_<alan>
 * biçimindedir. Silinen satırın sırası boş kalır, sunucu boş satırı atlar.
 */
export function registerLineRows(Alpine) {
  Alpine.data('axLineRows', () => ({
    /** Kaydedilmemiş değişiklik var: saklanan tutarlar artık geçerli değildir. */
    touched: false,
    body: null,

    /** Düğme bileşeninin kendi x-data'sı vardır; oradan çağrılınca $root düğmedir. Gövde bu yüzden baştan alınır. */
    init() {
      this.body = this.$root.querySelector('tbody')
    },

    addLine() {
      const count = this.$refs.count
      const index = Number(count.value) || 0
      const holder = document.createElement('template')
      holder.innerHTML = this.$refs.blank.innerHTML.replaceAll('__i__', String(index))
      const row = holder.content.querySelector('tr')
      this.body.append(row)
      count.value = String(index + 1)
      this.$nextTick(() => row.querySelector('input:not([type="hidden"]), select, button')?.focus())
    },

    removeLine(el) {
      el.closest('tr').remove()
      this.touched = true
    },
  }))
}
