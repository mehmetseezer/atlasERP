/**
 * Canlı iletim merkezi: bütün sekmeler için tek SSE bağlantısı tutar (ADR-0061).
 *
 * HTTP/1.1'de tarayıcı bir adrese en çok 6 bağlantı açar; sekme başına bağlantı 6 sekmede uygulamayı kilitler.
 * Merkez SharedWorker'da (yoksa sekmelerden birinde) çalışır. Sekme istediği kanalları bildirir:
 *   { scope, csrf, channels }   scope kullanıcı ve şirkettir; değişince akış yeniden açılır (kimliği oturuma bağlıdır)
 *   { bye: true }               sekme kapandı
 * Merkez, kanalı isteyen sekmelere { channel, data } gönderir.
 */
import { Transmit } from '@adonisjs/transmit-client'

const RETRY_MIN = 5_000
const RETRY_MAX = 300_000

/** crypto.randomUUID yalnızca HTTPS'te vardır; yerel ağda http ile açılan kurulumda da çalışması gerekir. */
export const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')

/** `onLost`: akış kendiliğinden geri gelmeyecek biçimde kapandı. */
export function openTransmit({ baseUrl, csrf, onOpen, onLost }) {
  const sign = (request) => request.headers.set('X-CSRF-TOKEN', csrf())
  return new Transmit({
    baseUrl,
    uidGenerator: randomId,
    maxReconnectAttempts: 20,
    beforeSubscribe: sign,
    beforeUnsubscribe: sign,
    onReconnectFailed: onLost,
    eventSourceFactory: (url, options) => {
      const source = new EventSource(url, options)
      source.addEventListener('open', onOpen)
      // Sunucu akışı reddederse (401, 503) tarayıcı yeniden denemez.
      source.addEventListener('error', () => source.readyState === EventSource.CLOSED && onLost())
      return source
    },
  })
}

export function createHub({ baseUrl, open = openTransmit, lingerMs = 5_000 }) {
  const tabs = new Map() // sekme → { scope, channels, send }
  const subscriptions = new Map() // kanal → { sub, leave }
  let transmit = null
  let scope = null
  let csrf = ''
  let retry = null
  let retryMs = RETRY_MIN

  const listeners = (channel) => [...tabs.values()].filter((tab) => tab.scope === scope && tab.channels.has(channel))

  function close() {
    for (const { leave } of subscriptions.values()) clearTimeout(leave)
    subscriptions.clear()
    clearTimeout(retry)
    retry = null
    transmit?.close()
    transmit = null
  }

  function connect() {
    const mine = open({
      baseUrl,
      csrf: () => csrf,
      onOpen: () => (retryMs = RETRY_MIN),
      onLost: () => {
        if (transmit !== mine) return
        close()
        retry = setTimeout(settle, retryMs)
        retryMs = Math.min(retryMs * 2, RETRY_MAX)
      },
    })
    transmit = mine
  }

  function leave(channel, entry) {
    subscriptions.delete(channel)
    if (subscriptions.size === 0) close()
    else entry.sub.delete()
  }

  function settle() {
    retry = null
    const wanted = new Set([...tabs.values()].filter((tab) => tab.scope === scope).flatMap((tab) => [...tab.channels]))
    for (const [channel, entry] of subscriptions) {
      if (wanted.has(channel)) {
        clearTimeout(entry.leave)
        entry.leave = undefined
      } else {
        // Sayfa değiştirirken aynı kanal hemen yeniden istenebilir; abonelik kısa süre bekletilir.
        entry.leave ??= setTimeout(() => leave(channel, entry), lingerMs)
      }
    }
    if (wanted.size && !transmit) connect()
    for (const channel of wanted) {
      let entry = subscriptions.get(channel)
      if (!entry) {
        entry = { sub: transmit.subscription(channel), leave: undefined }
        entry.sub.onMessage((data) => {
          for (const tab of listeners(channel)) tab.send({ channel, data })
        })
        subscriptions.set(channel, entry)
      }
      if (!entry.sub.isCreated) entry.sub.create()
    }
  }

  return {
    receive(tab, message, send) {
      if (message.bye) tabs.delete(tab)
      else {
        tabs.set(tab, { scope: message.scope, channels: new Set(message.channels), send })
        // Kanal istemeyen sayfa (ör. giriş ekranı) öbür sekmelerin akışını kapatmaz.
        if (message.channels.length) {
          csrf = message.csrf
          if (scope !== message.scope) {
            close()
            scope = message.scope
          }
        }
      }
      // Bağlantı yeniden denenmeyi bekliyorsa sayfa geçişi beklemeyi kısaltmaz (oturumu kapanmış sekme sunucuyu yormaz).
      if (!retry) settle()
    },
  }
}
