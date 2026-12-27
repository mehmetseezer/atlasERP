/**
 * Kayıt formu koruması. İşlem bölmesinde Kaydet simgesi olan her sayfada kendiliğinden çalışır:
 *
 *   - Değişiklik varken "Kaydedilmedi" işareti görünür; sayfadan ayrılırken ya da sayfadaki başka bir
 *     form gönderilirken (ör. Satırı ekle, Onayla) sorulur.
 *   - Hatayla dönen formda ilk hatalı alana gidilir. Alan kapalı bölümdeyse bölüm açılır; tarayıcının
 *     zorunlu alan denetimi de kapalı bölümdeki alanı gösterebilir.
 */
import { __ } from '../lib/i18n.js'
import { askConfirm } from './confirm_dialog.js'

const LEAVE = {
  title: __('Kaydedilmemiş değişiklikler var'),
  confirmText: __('Kaydetmeden devam et'),
  cancelText: __('Sayfada kal'),
  isDanger: true,
}

let tracked = null // { form, baseline, failed }
let leaving = false

export function serializeForm(form) {
  return JSON.stringify(
    Array.from(new FormData(form), ([name, value]) => [name, typeof value === 'string' ? value : value.name])
  )
}

const saveButton = () => document.querySelector('#main-content .ax-apane__icon[type="submit"][form]')

export function isDirty() {
  if (!tracked?.form.isConnected) return false
  return tracked.failed || (tracked.baseline !== null && serializeForm(tracked.form) !== tracked.baseline)
}

function showState() {
  const note = document.querySelector('[data-unsaved]')
  if (note) note.textContent = isDirty() ? __('Kaydedilmedi') : ''
}

/** Alanı saran kapalı bölümleri açar. */
export function revealField(field, Alpine) {
  for (let section = field.closest('.ax-section'); section; section = section.parentElement?.closest('.ax-section')) {
    const state = Alpine.$data(section)
    if (state && 'open' in state) state.open = true
  }
}

function connect(Alpine) {
  leaving = false
  const form = saveButton()?.form
  tracked = null
  if (!form || 'noGuard' in form.dataset) return
  const invalid = form.querySelector('[aria-invalid="true"]')
  // Reddedilen formdaki değerler henüz kayıtlı değildir.
  tracked = { form, baseline: null, failed: Boolean(invalid) }
  showState()
  if (!invalid) return
  Alpine.nextTick(() => {
    revealField(invalid, Alpine)
    Alpine.nextTick(() => {
      invalid.focus({ preventScroll: true })
      invalid.scrollIntoView({ block: 'center' })
    })
  })
}

function askToLeave(message, proceed) {
  askConfirm({
    ...LEAVE,
    message,
    onConfirm: () => {
      leaving = true
      proceed()
    },
  })
}

export function installFormGuard(Alpine) {
  // turbo:load ve turbo:render aynı sayfa için art arda gelebilir; form aynıysa yeniden bağlanmaz.
  const attach = () => {
    if (!tracked?.form.isConnected || saveButton()?.form !== tracked.form) connect(Alpine)
  }
  document.addEventListener('turbo:load', attach)
  document.addEventListener('turbo:render', attach)

  // Bileşenler açılışta alan doldurabilir (arama, tarih): karşılaştırma ilk etkileşimdeki hâle göredir.
  for (const type of ['pointerdown', 'keydown', 'focusin'])
    document.addEventListener(
      type,
      () => {
        if (tracked && tracked.baseline === null) tracked.baseline = serializeForm(tracked.form)
      },
      true
    )
  let timer
  const changed = () => {
    if (!tracked) return
    clearTimeout(timer)
    timer = setTimeout(showState, 80)
  }
  for (const type of ['input', 'change', 'click']) document.addEventListener(type, changed)

  document.addEventListener(
    'invalid',
    (event) => {
      if (event.target.offsetParent === null) {
        revealField(event.target, Alpine)
        // Bölüm açılınca tarayıcı uyarısı alanın yanında yeniden gösterilir.
        const form = event.target.form
        if (form && !form.dataset.revealing) {
          form.dataset.revealing = '1'
          setTimeout(() => {
            delete form.dataset.revealing
            form.reportValidity()
          }, 50)
        }
      }
    },
    true
  )

  document.addEventListener(
    'submit',
    (event) => {
      const form = event.target
      if (!tracked || leaving || form === tracked.form || !isDirty()) return
      // Yan paneldeki yorum ve ek formları sayfayı yenilemez.
      if (form.method.toLowerCase() !== 'post' || form.closest('turbo-frame') || 'noGuard' in form.dataset) return
      event.preventDefault()
      event.stopImmediatePropagation()
      const { submitter } = event
      askToLeave(__('Bu işlem sayfayı yeniler ve formdaki değişiklikler kaybolur. Önce kaydetmeniz önerilir.'), () =>
        form.requestSubmit(submitter?.form === form ? submitter : undefined)
      )
    },
    true
  )
  document.addEventListener('submit', (event) => {
    if (tracked && event.target === tracked.form && !event.defaultPrevented) leaving = true
  })
  document.addEventListener('turbo:submit-end', ({ detail }) => {
    // Başarılı gönderim yönlendirmeyle biter; koruma yeni sayfada yeniden kurulur. Reddedilirse sürer.
    if (!detail.success) leaving = false
  })
  // Gönderilen formun kendi onayından vazgeçilirse koruma sürer.
  document.addEventListener('click', (event) => {
    if (event.target.closest?.('[data-confirm-cancel]')) leaving = false
  })
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') leaving = false
  })

  document.addEventListener('turbo:before-visit', (event) => {
    if (leaving || !isDirty()) return
    event.preventDefault()
    const { url } = event.detail
    askToLeave(__('Sayfadan ayrılırsanız formdaki değişiklikler kaybolur.'), () => window.Turbo.visit(url))
  })
  window.addEventListener('beforeunload', (event) => {
    if (!leaving && isDirty()) event.preventDefault()
  })
}
