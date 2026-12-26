/**
 * Builder ekranlarının ortak kaydetme adımı (pages/builder/partials/_preview.edge): tanım önce sunucuda denetlenip
 * değişecek dosyalar gösterilir, onaylanınca yazılır. Bileşen `kind`, `module`, `mode` ve `payload()` verir.
 */
import { getCsrfToken } from '../lib/csrf.js'

const SAVING = {
  busy: false,
  error: '',
  previewOpen: false,
  files: [],
  digest: '',
  selected: 0,
  allowConflicts: false,

  form(extra) {
    return new URLSearchParams({
      _csrf: getCsrfToken(),
      kind: this.kind,
      module: this.module,
      mode: this.mode,
      payload: JSON.stringify(this.payload()),
      backfill: JSON.stringify(this.backfill?.() ?? {}),
      ...extra,
    })
  },
  async send(action, extra = {}) {
    this.busy = true
    this.error = ''
    try {
      const form = this.form(extra)
      const response = await fetch(`/_dev/builder/${action}`, { method: 'POST', headers: { Accept: 'application/json' }, body: form }).catch(() => undefined)
      if (!response) {
        this.error = 'Sunucuya ulaşılamadı.'
        return undefined
      }
      const body = await response.json().catch(() => ({}))
      if (response.ok) return body
      this.error = body.error?.message || `İstek başarısız (${response.status}).`
    } catch (error) {
      // İstek gönderilmeden ekranda çıkan hata: sunucu sorunu gibi gösterilmez.
      console.error(error)
      this.error = `Tanım hazırlanamadı: ${error.message}`
    } finally {
      this.busy = false
    }
    return undefined
  },
  async preview() {
    const result = await this.send('preview')
    if (!result) {
      this.previewOpen = false
      this.$nextTick(() => this.$refs.error?.scrollIntoView({ block: 'center' }))
      return
    }
    this.files = result.files
    this.digest = result.digest
    this.selected = Math.max(0, result.files.findIndex((f) => f.conflicts))
    this.allowConflicts = false
    this.previewOpen = true
  },
  async apply() {
    const result = await this.send('apply', { digest: this.digest, ...(this.allowConflicts ? { allowConflicts: '1' } : {}) })
    if (result) window.location.assign(result.redirect)
  },
  get conflicts() {
    return this.files.filter((f) => f.conflicts).length
  },
  get current() {
    return this.files[this.selected]
  },
}

/** Getter'lar yayılınca değere döner; bu yüzden tanımlarıyla kopyalanır. */
export const withSaving = (component) => Object.defineProperties(component, Object.getOwnPropertyDescriptors(SAVING))
