/**
 * Alpine.store('toasts') + window.Atlas.toast API + 'atlas:toast' window event bridge.
 *
 * Extracted verbatim from the legacy resources/js/app.js.
 */
import { __ } from '../lib/i18n.js'

export function registerToastStore(Alpine) {
  Alpine.store('toasts', {
    items: [],
    history: [],
    unreadCount: 0,
    _lastKey: '',
    _lastAt: 0,
    add({ type = 'info', title = '', message = '', duration = 4500 }) {
      const key = `${type}|${title}|${message}`
      const now = Date.now()
      if (key === this._lastKey && now - this._lastAt < 2500) {
        return
      }
      this._lastKey = key
      this._lastAt = now
      const id = now + Math.random().toString(36).substring(2, 9)
      const time = new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
      const toast = { id, type, title, message, duration, time }
      this.items.push(toast)
      this.history = [toast, ...this.history].slice(0, 15)
      this.unreadCount++

      if (duration > 0) {
        setTimeout(() => {
          this.remove(id)
        }, duration)
      }
    },
    markAllRead() {
      this.unreadCount = 0
    },
    clearHistory() {
      this.history = []
      this.unreadCount = 0
    },
    remove(id) {
      this.items = this.items.filter((t) => t.id !== id)
    },
    clear() {
      this.items = []
    },
  })

  // Global JS Helper: window.Atlas.toast
  window.Atlas = window.Atlas || {}
  window.Atlas.toast = {
    show: (message, opts = {}) => Alpine.store('toasts').add({ message, ...opts }),
    success: (message, title = __('İşlem Başarılı'), opts = {}) =>
      Alpine.store('toasts').add({ type: 'success', title, message, ...opts }),
    error: (message, title = __('Hata Oluştu'), opts = {}) =>
      Alpine.store('toasts').add({ type: 'error', title, message, ...opts }),
    warning: (message, title = __('Dikkat'), opts = {}) =>
      Alpine.store('toasts').add({ type: 'warning', title, message, ...opts }),
    info: (message, title = __('Bilgilendirme'), opts = {}) =>
      Alpine.store('toasts').add({ type: 'info', title, message, ...opts }),
  }

  // Global Event listener for custom event dispatching
  window.addEventListener('atlas:toast', (e) => {
    if (e.detail) {
      Alpine.store('toasts').add(e.detail)
    }
  })
}
