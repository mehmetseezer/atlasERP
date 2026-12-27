/**
 * Barkod okutma alanları. El terminali okuyucusu kodu yazıp Enter'a basar.
 *
 * Alpine.data('axScanLines', url) — belge satırları: kod sunucuda çözülür, satırın miktarı, lotu ve okutulan kodu
 * dolar. Satır: <tr data-scan-line="<id>" data-remaining data-tracking data-lots="required">, alanlar qty_<id>,
 * lots_<id>, to_<id>, scan_<id>.
 * Alpine.data('axScanField') — tek alanlı form: kamera kodu alana yazar ve formu gönderir.
 */
import { __ } from '../lib/i18n.js'
import { addLot, addQty, pickRow } from '../lib/scan_rows.js'
import { cameraSupported, scanWithCamera } from '../lib/camera_scan.js'

const cameraFailed = __('Kamera açılamadı: tarayıcının kamera iznini denetleyin.')

export function registerScanInput(Alpine) {
  Alpine.data('axScanField', () => ({
    hasCamera: cameraSupported(),

    async camera() {
      const form = this.$root
      try {
        const code = await scanWithCamera()
        if (!code) return
        this.$refs.code.value = code
        form.requestSubmit()
      } catch {
        this.$refs.code.placeholder = cameraFailed
      }
    },
  }))

  Alpine.data('axScanLines', (url) => ({
    code: '',
    message: '',
    failed: false,
    started: false,
    last: null,
    hasCamera: cameraSupported(),
    /** Okuyucu yanıttan hızlıdır; okutmalar sırayla işlenir. */
    queue: Promise.resolve(),

    submit() {
      const code = this.code.trim()
      this.code = ''
      if (code) this.queue = this.queue.then(() => this.resolve(code))
    },

    async camera() {
      try {
        const code = await scanWithCamera()
        if (code) this.queue = this.queue.then(() => this.resolve(code))
      } catch {
        this.say(cameraFailed, true)
      }
    },

    say(message, failed = false) {
      this.message = message
      this.failed = failed
    },

    field(kind, id) {
      return document.querySelector(`[name="${kind}_${CSS.escape(id)}"]`)
    },

    rows() {
      return [...document.querySelectorAll('[data-scan-line]')].map((el) => ({
        el,
        id: el.dataset.scanLine,
        remaining: el.dataset.remaining,
        qty: this.started ? this.field('qty', el.dataset.scanLine)?.value : '0',
      }))
    },

    async resolve(code) {
      let found
      try {
        const res = await fetch(`${url}?code=${encodeURIComponent(code)}`, { headers: { Accept: 'application/json' } })
        const body = await res.json()
        if (!res.ok) return this.say(body.error?.message ?? __('Kod çözülemedi.'), true)
        found = body
      } catch {
        return this.say(__('Sunucuya ulaşılamadı; kodu yeniden okutun.'), true)
      }
      if (found.kind === 'location') return this.place(found)
      const rows = this.rows()
      const hit = pickRow(rows, found.transferLines)
      if (!hit) return this.say(__('{variantCode}: emirdeki miktar tamam, fazlası okutulamaz.', { variantCode: found.variantCode }), true)
      const { el, id } = hit.row
      const tracked = el.dataset.tracking !== 'none'
      const lots = this.field('lots', id)
      let lotText = this.started ? (lots?.value ?? '') : ''
      if (tracked && found.lotCode) {
        lotText = addLot(lotText, { code: found.lotCode, qty: hit.qty, expiry: found.expiryDate, serial: el.dataset.tracking === 'serial' })
        if (lotText === null) return this.say(`${found.lotCode} zaten okutuldu.`, true)
      }
      this.start()
      this.last = id
      this.field('scan', id).value = code
      if (tracked && !found.lotCode && el.dataset.lots === 'required') {
        lots?.focus()
        return this.say(__('{variantCode} okutuldu; miktarı ve lot/seri numarasını girin.', { variantCode: found.variantCode }))
      }
      const qty = this.field('qty', id)
      qty.value = addQty(qty.value, hit.qty)
      if (lots) lots.value = lotText
      this.say(`${found.variantCode}${found.lotCode ? ` · ${found.lotCode}` : ''}: ${qty.value} / ${Number(el.dataset.remaining)}`)
    },

    /** İlk okutmada miktarlar sıfırlanır: okutulmayan satır doğrulanmış sayılmaz. */
    start() {
      if (this.started) return
      this.started = true
      for (const { id } of this.rows()) {
        const qty = this.field('qty', id)
        if (qty) qty.value = '0'
      }
    },

    /** Raf okutulunca son okutulan satırın hedefi olur. */
    place(found) {
      const target = this.last && this.field('to', this.last)
      if (!target) return this.say(__('{path}: önce rafa konan ürünü okutun.', { path: found.path }), true)
      if (![...target.options].some((o) => o.value === found.locationId)) return this.say(__('{path} bu emrin hedefinde değil.', { path: found.path }), true)
      target.value = found.locationId
      this.say(__('Hedef raf {path}', { path: found.path }))
    },
  }))
}
