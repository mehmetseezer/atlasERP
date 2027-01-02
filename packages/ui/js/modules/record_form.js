/**
 * Atlas ERP — Global Fluent 2 Record View-Mode → Edit-Mode Engine
 * Locks existing record forms (form[data-fluent-record-form="true"]) into clean
 * read-only mode on load; clicking "Düzenle" unlocks fields & swaps Command Bar actions.
 */
import { __ } from '../lib/i18n.js'
export function initFluentRecordForms() {
  const forms = document.querySelectorAll('form[data-fluent-record-form="true"]')
  forms.forEach((form) => {
    if (!(form instanceof HTMLFormElement) || form.dataset.fluentRecordInit === '1') return
    form.dataset.fluentRecordInit = '1'

    const submitBtn =
      (form.id ? document.querySelector(`button[type="submit"][form="${form.id}"]`) : null) ||
      form.querySelector('button[type="submit"]')
    if (!submitBtn || !submitBtn.parentElement) return

    const actionsParent = submitBtn.parentElement
    const backLink = Array.from(actionsParent.querySelectorAll('a')).find((a) =>
      /vazgeç|iptal/i.test((a.textContent || '').trim())
    )

    const editBtn = document.createElement('button')
    editBtn.type = 'button'
    editBtn.className =
      'inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold bg-[var(--ax-primary)] hover:bg-[var(--ax-primary-hover)] text-[var(--ax-on-primary)] transition-colors cursor-pointer'
    editBtn.innerHTML = `<i class="ti ti-edit text-xs" aria-hidden="true"></i><span>${__('Düzenle')}</span>`

    const cancelEditBtn = document.createElement('button')
    cancelEditBtn.type = 'button'
    cancelEditBtn.className =
      'inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold bg-white border border-[#d1d1d1] hover:bg-[#f5f5f5] text-[#242424] transition-colors cursor-pointer'
    cancelEditBtn.innerHTML =
      `<i class="ti ti-x text-xs" aria-hidden="true"></i><span>${__('Vazgeç')}</span>`

    actionsParent.insertBefore(cancelEditBtn, submitBtn)
    actionsParent.insertBefore(editBtn, submitBtn)

    const editBanner = document.createElement('div')
    editBanner.className =
      'fluent-edit-banner flex items-center justify-between gap-3 px-4 py-2.5 rounded-lg bg-[var(--ax-info-bg)] border border-[var(--ax-info-stroke)] text-[var(--ax-info)] text-xs font-medium'
    editBanner.innerHTML =
      `<div class="flex items-center gap-2"><i class="ti ti-edit text-sm shrink-0" aria-hidden="true"></i><span><strong>${__('Düzenleme modu aktif')}</strong> · ${__('Değişikliklerinizi tamamladıktan sonra Kaydet düğmesine basın.')}</span></div><span class="text-[11px] opacity-80 hidden sm:inline shrink-0">${__('İptal için Esc')}</span>`
    form.prepend(editBanner)

    let isEditing = false

    const enterViewMode = (shouldReset = false) => {
      isEditing = false
      if (shouldReset) {
        form.reset()
        form.querySelectorAll('input, select, textarea').forEach((el) => {
          el.dispatchEvent(new Event('input', { bubbles: true }))
          el.dispatchEvent(new Event('change', { bubbles: true }))
        })
      }
      form.classList.add('fluent-view-mode')
      form.querySelectorAll('input:not([type="hidden"]), select, textarea').forEach((field) => {
        if (!field.disabled) {
          field.disabled = true
          field.dataset.fluentLocked = '1'
        }
      })
      editBtn.style.display = ''
      submitBtn.style.display = 'none'
      cancelEditBtn.style.display = 'none'
      editBanner.style.display = 'none'
      if (backLink) backLink.style.display = ''
    }

    const enterEditMode = () => {
      isEditing = true
      form.classList.remove('fluent-view-mode')
      form.querySelectorAll('[data-fluent-locked="1"]').forEach((field) => {
        field.disabled = false
        delete field.dataset.fluentLocked
      })
      editBtn.style.display = 'none'
      submitBtn.style.display = ''
      cancelEditBtn.style.display = ''
      editBanner.style.display = ''
      if (backLink) backLink.style.display = 'none'

      const firstEditable = form.querySelector(
        'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([disabled]), textarea:not([disabled]), select:not([disabled])'
      )
      if (firstEditable && typeof firstEditable.focus === 'function') {
        firstEditable.focus()
      }
    }

    editBtn.addEventListener('click', enterEditMode)
    cancelEditBtn.addEventListener('click', () => enterViewMode(true))

    const onKeyDown = (e) => {
      if (!document.body.contains(form)) {
        document.removeEventListener('keydown', onKeyDown)
        return
      }
      if (e.key === 'Escape' && isEditing) {
        enterViewMode(true)
      }
    }
    document.addEventListener('keydown', onKeyDown)

    enterViewMode(false)
  })
}
