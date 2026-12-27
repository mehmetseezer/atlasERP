/**
 * Atlas ERP — Global Fluent 2 Confirm Dialog Controller
 * Replaces native browser window.confirm() with an accessible Smoke + Solid Fluent 2 modal.
 * Usage: <form data-confirm="Bu kaydı silmek istediğinize emin misiniz?" data-confirm-title="Kaydı Sil">
 */
import { __ } from '../lib/i18n.js'
let openConfirm = null

/** Betikten sorar: { title, message, confirmText, cancelText, isDanger, onConfirm }. */
export function askConfirm(options) {
  // Pencere yoksa (yalın sayfa) işlem engellenmez.
  if (!openConfirm?.(options)) options.onConfirm()
}

export function initFluentConfirmDialog() {
  if (window.__atlasConfirmBound) return
  window.__atlasConfirmBound = true

  let pendingForm = null
  let pendingTrigger = null
  let pendingAction = null
  let returnFocus = null

  function getEls() {
    const backdrop = document.getElementById('atlas-confirm-modal')
    if (!backdrop) return null
    return {
      backdrop,
      title: backdrop.querySelector('[data-confirm-title]'),
      message: backdrop.querySelector('[data-confirm-message]'),
      confirmBtn: backdrop.querySelector('[data-confirm-ok]'),
      cancelBtn: backdrop.querySelector('button[data-confirm-cancel]'),
    }
  }

  function closeDialog() {
    const els = getEls()
    if (!els) return
    els.backdrop.style.display = 'none'
    els.backdrop.setAttribute('aria-hidden', 'true')
    pendingForm = null
    pendingTrigger = null
    pendingAction = null
    returnFocus?.focus?.()
    returnFocus = null
  }

  function openDialog({ title, message, confirmText, cancelText, isDanger, form, trigger, onConfirm }) {
    const els = getEls()
    if (!els) return false

    pendingForm = form || null
    pendingTrigger = trigger || null
    pendingAction = onConfirm || null
    returnFocus = document.activeElement
    if (els.cancelBtn) els.cancelBtn.textContent = cancelText || __('Vazgeç')

    if (els.title) els.title.textContent = title || __('İşlemi Onayla')
    if (els.message)
      els.message.textContent = message || __('Bu işlemi gerçekleştirmek istediğinize emin misiniz?')
    if (els.confirmBtn) {
      els.confirmBtn.textContent = confirmText || __('Onayla')
      els.confirmBtn.className = isDanger ? 'ax-btn ax-btn--danger-solid' : 'ax-btn ax-btn--primary'
    }

    els.backdrop.style.display = 'flex'
    els.backdrop.setAttribute('aria-hidden', 'false')
    els.confirmBtn?.focus()
    return true
  }

  openConfirm = openDialog

  function upgradeNativeConfirmForms() {
    document.querySelectorAll('form[onsubmit]').forEach((form) => {
      const raw = form.getAttribute('onsubmit') || ''
      const match = raw.match(/confirm\((['"])([\s\S]*?)\1\)/)
      if (match) {
        if (!form.hasAttribute('data-confirm')) {
          form.setAttribute('data-confirm', match[2])
        }
        form.removeAttribute('onsubmit')
      }
    })
  }

  upgradeNativeConfirmForms()
  document.addEventListener('DOMContentLoaded', upgradeNativeConfirmForms)
  document.addEventListener('turbo:load', upgradeNativeConfirmForms)

  document.addEventListener(
    'submit',
    (event) => {
      const form = event.target
      if (!(form instanceof HTMLFormElement)) return
      const msg = form.getAttribute('data-confirm')
      if (!msg || form.dataset.confirmApproved === '1') {
        delete form.dataset.confirmApproved
        return
      }
      event.preventDefault()
      event.stopImmediatePropagation()
      const isDanger = /sil|iptal|kaldır|reddet|durdur/i.test(msg)
      openDialog({
        title:
          form.getAttribute('data-confirm-title') ||
          (isDanger ? __('İşlemi Onayla') : __('Devam Edilsin mi?')),
        message: msg,
        confirmText: form.getAttribute('data-confirm-ok') || (isDanger ? __('Evet, Onayla') : __('Onayla')),
        isDanger,
        form,
      })
    },
    true
  )

  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null
    if (!target) return

    const okBtn = target.closest('[data-confirm-ok]')
    if (okBtn) {
      const formToSubmit = pendingForm
      const triggerToClick = pendingTrigger
      const actionToRun = pendingAction
      closeDialog()
      if (actionToRun) {
        actionToRun()
      } else if (formToSubmit) {
        formToSubmit.dataset.confirmApproved = '1'
        formToSubmit.requestSubmit ? formToSubmit.requestSubmit() : formToSubmit.submit()
      } else if (triggerToClick) {
        triggerToClick.dataset.confirmApproved = '1'
        triggerToClick.click()
      }
      return
    }

    if (target.closest('[data-confirm-cancel]') || target.id === 'atlas-confirm-modal') {
      closeDialog()
    }
  })

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      const els = getEls()
      if (els && els.backdrop.style.display === 'flex') {
        closeDialog()
      }
    }
  })
}
