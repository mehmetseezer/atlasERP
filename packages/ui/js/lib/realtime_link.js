/**
 * Sekmeyi canlı iletim merkezine bağlar: SharedWorker; yoksa kilidi alan sekme merkez olur ve öbürleriyle
 * BroadcastChannel üzerinden konuşur; o da yoksa sekme kendi bağlantısını açar.
 */
import { createHub, randomId } from './realtime_hub.js'

const NAME = 'atlas-realtime'

function viaTabs(onMessage) {
  const id = randomId()
  let last = null
  let hub = null
  const lead = () => (hub = createHub({ baseUrl: window.location.origin }))
  if (!navigator.locks || typeof BroadcastChannel === 'undefined') {
    lead()
    return (message) => hub.receive(id, message, onMessage)
  }
  const bus = new BroadcastChannel(NAME)
  const deliver = (from, message) =>
    hub.receive(from, message, from === id ? onMessage : (data) => bus.postMessage({ to: from, data }))
  bus.onmessage = ({ data: { from, to, message, data, hello } }) => {
    if (to === id) onMessage(data)
    else if (message && hub) deliver(from, message)
    else if (hello && last) bus.postMessage({ from: id, message: last })
  }
  // Kilit sekme kapanana dek tutulur; sonra sıradaki sekme merkez olur ve kanalları yeniden sorar.
  navigator.locks.request(NAME, () => {
    lead()
    if (last) deliver(id, last)
    bus.postMessage({ hello: true })
    return new Promise(() => {})
  })
  return (message) => {
    last = message
    if (hub) deliver(id, message)
    else bus.postMessage({ from: id, message })
  }
}

/** Merkeze ileti gönderen işlevi verir. */
export function connectRealtime(onMessage) {
  if (typeof SharedWorker === 'undefined') return viaTabs(onMessage)
  let last = null
  let send
  try {
    const worker = new SharedWorker(new URL('../workers/realtime_worker.js', import.meta.url), { type: 'module', name: NAME })
    worker.port.onmessage = ({ data }) => onMessage(data)
    worker.onerror = () => {
      worker.onerror = null
      send = viaTabs(onMessage)
      if (last) send(last)
    }
    send = (message) => worker.port.postMessage(message)
  } catch {
    send = viaTabs(onMessage)
  }
  return (message) => {
    last = message
    send(message)
  }
}
