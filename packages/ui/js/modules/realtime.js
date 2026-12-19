/**
 * Canlı iletim istemcisi (PDF 14.5): Transmit (SSE) → Turbo.
 *
 * - Bildirim kanalı: <meta name="atlas-realtime"> içindeki kullanıcı kanalına abone olur; gelen
 *   bildirim zil sayacını artırır, açık bildirim listesini yeniler ve toast gösterir.
 * - Olay kanalları: sayfadaki [data-realtime-channel] öğeleri modül kanalına abone olur. Olay
 *   veri taşımaz; sayfa Turbo "refresh" akışıyla sunucudan yeniden render edilir (aynı Edge
 *   partial'ı, aynı yetki denetimi). Kullanıcı formda yazarken yenileme odak kaybolana dek ertelenir.
 *
 * Oturum veya şirket değişince (Turbo gezinmesi) abonelikler meta etiketine göre güncellenir.
 */
import { Transmit } from '@adonisjs/transmit-client'
import { getCsrfToken } from '../lib/csrf.js'

let transmit = null
const subscriptions = new Map() // kanal → { sub, off }
let pendingRefresh = null

function client() {
  if (transmit) return transmit
  transmit = new Transmit({
    baseUrl: window.location.origin,
    maxReconnectAttempts: 20,
    beforeSubscribe: (request) => request.headers.set('X-CSRF-TOKEN', getCsrfToken()),
    beforeUnsubscribe: (request) => request.headers.set('X-CSRF-TOKEN', getCsrfToken()),
  })
  return transmit
}

function readConfig() {
  const meta = document.querySelector('meta[name="atlas-realtime"]')
  if (!meta || !meta.content) return null
  try {
    return JSON.parse(meta.content)
  } catch {
    return null
  }
}

function isEditing() {
  const el = document.activeElement
  if (!el || !el.closest) return false
  return !!el.closest('form') && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)
}

function refreshPage() {
  if (pendingRefresh) return
  pendingRefresh = setTimeout(function run() {
    if (isEditing()) {
      pendingRefresh = setTimeout(run, 1500)
      return
    }
    pendingRefresh = null
    if (window.Turbo && typeof window.Turbo.renderStreamMessage === 'function') {
      window.Turbo.renderStreamMessage('<turbo-stream action="refresh"></turbo-stream>')
    } else {
      window.location.reload()
    }
  }, 400)
}

function onNotification(Alpine, data) {
  const store = Alpine.store('notifications')
  store.unread += 1
  const frame = document.getElementById('ax-notifications')
  if (frame && frame.getAttribute('complete') !== null && typeof frame.reload === 'function') frame.reload()
  Alpine.store('toasts').add({
    type: 'info',
    title: data.title || 'Bildirim',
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
      if (data && data.type === 'event' && (filter.length === 0 || filter.includes(data.event))) refreshPage()
    })
  })
  return { config, channels }
}

async function sync(Alpine) {
  const { config, channels } = want(Alpine)
  if (config && typeof config.unread === 'number') Alpine.store('notifications').unread = config.unread
  for (const [channel, entry] of subscriptions) {
    if (channels.has(channel)) continue
    subscriptions.delete(channel)
    entry.off()
    entry.sub.delete().catch(() => {})
  }
  if (channels.size === 0) return
  for (const [channel, handler] of channels) {
    const existing = subscriptions.get(channel)
    if (existing) {
      existing.handler = handler
      continue
    }
    const sub = client().subscription(channel)
    const entry = { sub, handler, off: () => {} }
    entry.off = sub.onMessage((data) => entry.handler(data))
    subscriptions.set(channel, entry)
    sub.create().catch(() => subscriptions.delete(channel))
  }
}

export function initRealtime(Alpine) {
  Alpine.store('notifications', { unread: 0 })
  const run = () => sync(Alpine).catch(() => {})
  document.addEventListener('turbo:load', run)
  if (document.readyState !== 'loading') run()
}
