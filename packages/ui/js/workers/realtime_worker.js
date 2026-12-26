/** Bütün sekmelerin paylaştığı canlı bağlantı (lib/realtime_hub.js). Son sekme kapanınca tarayıcı bu betiği de kapatır. */
import { createHub } from '../lib/realtime_hub.js'

const hub = createHub({ baseUrl: self.location.origin })

self.addEventListener('connect', (event) => {
  const [port] = event.ports
  port.onmessage = ({ data }) => hub.receive(port, data, (message) => port.postMessage(message))
})
