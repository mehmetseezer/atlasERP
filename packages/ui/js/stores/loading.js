/**
 * Alpine.store('loading') — Fluent 2 wait UX (<1s silent, 1-3s spinner, >3s progress) + window.Atlas.loading.
 *
 * Extracted verbatim from the legacy resources/js/app.js.
 */
import { __ } from '../lib/i18n.js'

export function registerLoadingStore(Alpine) {
  Alpine.store('loading', {
    stage: 'idle', // 'idle' | 'spinner' | 'progress'
    message: __('Yükleniyor…'),
    _spinnerTimer: null,
    _progressTimer: null,
    start(message = __('Sayfa yükleniyor…')) {
      this.stop()
      this.message = message
      this._spinnerTimer = setTimeout(() => {
        this.stage = 'spinner'
      }, 1000)
      this._progressTimer = setTimeout(() => {
        this.stage = 'progress'
      }, 3000)
    },
    stop() {
      if (this._spinnerTimer) clearTimeout(this._spinnerTimer)
      if (this._progressTimer) clearTimeout(this._progressTimer)
      this._spinnerTimer = null
      this._progressTimer = null
      this.stage = 'idle'
    },
  })

  window.Atlas = window.Atlas || {}
  window.Atlas.loading = {
    start: (message) => Alpine.store('loading').start(message),
    stop: () => Alpine.store('loading').stop(),
  }
}
