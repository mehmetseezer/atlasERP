/**
 * Builder ekranlarının ortak kaydetme adımı (pages/builder/partials/_preview.edge): tanım önce sunucuda denetlenip
 * değişecek dosyalar gösterilir, onaylanınca yazılır. Bileşen `kind`, `module`, `mode` ve `payload()` verir.
 *
 * İş sürerken ekran kilitlenmez: köşede ne yapıldığı yazar, tanım düzenlenmeye devam edilebilir. Önizleme her zaman
 * ekrandaki son tanımındır; yazılan da önizlenen tanımdır.
 */
import { __ } from '../lib/i18n.js'
import { getCsrfToken } from '../lib/csrf.js'

/** Kısa süren işte bildirim yanıp sönmez. */
const SHOW_AFTER_MS = 400
/** Bundan uzun sürerse beklemek gerekmediği söylenir. */
const SLOW_AFTER_MS = 3000

const SAVING = {
  busy: false,
  /** Köşedeki bildirimin metni; boşsa görünmez. */
  working: '',
  workingSlow: false,
  workingTimers: [],
  error: '',
  previewOpen: false,
  files: [],
  digest: '',
  selected: 0,
  allowConflicts: false,
  /** Önizlenen form; "Dosyaları yaz" bunu gönderir. */
  reviewed: '',

  form() {
    return new URLSearchParams({
      _csrf: getCsrfToken(),
      kind: this.kind,
      module: this.module,
      mode: this.mode,
      payload: JSON.stringify(this.payload()),
      backfill: JSON.stringify(this.backfill?.() ?? {}),
    })
  },
  startWork(message) {
    this.stopWork()
    this.busy = true
    this.error = ''
    this.workingTimers = [setTimeout(() => (this.working = message), SHOW_AFTER_MS), setTimeout(() => (this.workingSlow = true), SLOW_AFTER_MS)]
  },
  stopWork() {
    this.workingTimers.forEach(clearTimeout)
    this.workingTimers = []
    this.working = ''
    this.workingSlow = false
    this.busy = false
  },
  /** Sunucunun yanıtı ya da `{ failed: neden }` */
  async send(action, form) {
    const response = await fetch(`/_dev/builder/${action}`, { method: 'POST', headers: { Accept: 'application/json' }, body: new URLSearchParams(form) }).catch(() => undefined)
    if (!response) return { failed: __('Sunucuya ulaşılamadı.') }
    const body = await response.json().catch(() => ({}))
    return response.ok ? body : { failed: body.error?.message || __('İstek başarısız ({status}).', { status: response.status }) }
  },
  async preview() {
    if (this.busy) return
    const root = this.$root
    this.startWork(__('Değişecek dosyalar hazırlanıyor…'))
    let form
    let result
    try {
      // Hazırlanırken tanım değiştiyse eski sonuç gösterilmez, son hâli hazırlanır.
      do {
        form = this.form().toString()
        result = await this.send('preview', form)
        if (root?.isConnected === false) return
      } while (this.form().toString() !== form)
    } catch (error) {
      // İstek gönderilmeden ekranda çıkan hata: sunucu sorunu gibi gösterilmez.
      console.error(error)
      result = { failed: __('Tanım hazırlanamadı: {message}', { message: error.message }) }
    } finally {
      this.stopWork()
    }
    if (result.failed) {
      this.error = result.failed
      this.previewOpen = false
      this.$nextTick(() => this.$refs.error?.scrollIntoView({ block: 'center' }))
      return
    }
    this.files = result.files
    this.digest = result.digest
    this.reviewed = form
    this.selected = Math.max(0, result.files.findIndex((f) => f.conflicts))
    this.allowConflicts = false
    this.previewOpen = true
  },
  async apply() {
    if (this.busy) return
    const root = this.$root
    this.startWork(__('Dosyalar yazılıyor…'))
    const form = new URLSearchParams(this.reviewed)
    form.set('digest', this.digest)
    if (this.allowConflicts) form.set('allowConflicts', '1')
    const result = await this.send('apply', form.toString())
    if (root?.isConnected === false) {
      // Kullanıcı bu arada başka sayfaya geçti: oradan alınmaz, sonuç bildirilir.
      if (result.failed) window.Atlas?.toast?.error(result.failed, __('Dosyalar yazılmadı'))
      else window.Atlas?.toast?.success(__('Modülün dosyaları yazıldı.'))
      return
    }
    if (result.failed) {
      this.stopWork()
      this.error = result.failed
      return
    }
    // Yeni sayfa gelene kadar düğmeler kapalı kalır; geri tuşuyla dönülen sayfada açılır.
    window.addEventListener('pageshow', () => this.stopWork(), { once: true })
    window.location.assign(result.redirect)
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
