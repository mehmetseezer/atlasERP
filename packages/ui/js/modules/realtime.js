/**
 * Canlı iletim istemcisi (PDF 14.5): Transmit (SSE) → Turbo.
 *
 * - Bildirim kanalı: <meta name="atlas-realtime"> içindeki kullanıcı kanalına abone olur; gelen
 *   bildirim zil sayacını artırır, açık bildirim listesini yeniler ve toast gösterir.
 * - Olay kanalları: sayfadaki [data-realtime-channel] öğeleri modül kanalına abone olur. Olay
 *   veri taşımaz; sayfa Turbo "refresh" akışıyla (modules/page_refresh.js) sunucudan yeniden istenir ve
 *   yalnızca değişen kısımlar güncellenir (aynı Edge partial'ı, aynı yetki denetimi).
 *
 * Bağlantı sekmeler arasında paylaşılır (lib/realtime_hub.js). Oturum veya şirket değişince (Turbo gezinmesi)
 * abonelikler meta etiketine göre güncellenir.
 */
import { __ } from '../lib/i18n.js'
import { getCsrfToken } from '../lib/csrf.js'
import { connectRealtime } from '../lib/realtime_link.js'

let send = null
let handlers = new Map() // kanal → işlev

function readConfig() {
  const meta = document.querySelector('meta[name="atlas-realtime"]')
  if (!meta || !meta.content) return null
  try {
    return JSON.parse(meta.content)
  } catch {
    return null
  }
}

function onNotification(Alpine, data) {
  const store = Alpine.store('notifications')
  store.unread += 1
  const frame = document.getElementById('ax-notifications')
  if (frame && frame.getAttribute('complete') !== null && typeof frame.reload === 'function') frame.reload()
  Alpine.store('toasts').add({
    type: 'info',
    title: data.title || __('Bildirim'),
    message: data.body || '',
    duration: 6000,
  })
}

function want(Alpine) {
  const config = readConfig()
  const channels = new Map()
  if (config && config.notifications) channels.set(config.notifications, (data) => onNotification(Alpine, data))
  document.querySelectorAll('[data-realtime-channel]').forEach((el) => {
    const channel = el.getAttribute('data-realtime-channel')
    if (!channel || channels.has(channel)) return
    const filter = (el.getAttribute('data-realtime-events') || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    channels.set(channel, (data) => {
      if (data && data.type === 'event' && (filter.length === 0 || filter.includes(data.event)))
        window.Turbo.renderStreamMessage('<turbo-stream action="refresh"></turbo-stream>')
    })
  })
  return { config, channels }
}

function sync(Alpine) {
  const { config, channels } = want(Alpine)
  if (config && typeof config.unread === 'number') Alpine.store('notifications').unread = config.unread
  handlers = channels
  if (!send && channels.size === 0) return
  send ??= connectRealtime(({ channel, data }) => handlers.get(channel)?.(data))
  send({
    scope: document.querySelector('meta[name="atlas-user-scope"]')?.content ?? '',
    csrf: getCsrfToken(),
    channels: [...channels.keys()],
  })
}

export function initRealtime(Alpine) {
  Alpine.store('notifications', { unread: 0 })
  const run = () => sync(Alpine)
  document.addEventListener('turbo:load', run)
  window.addEventListener('pagehide', () => send?.({ bye: true }))
  // Tarayıcının önbelleğinden dönen sayfa turbo:load tetiklemez.
  window.addEventListener('pageshow', (event) => event.persisted && run())
  if (document.readyState !== 'loading') run()
}
