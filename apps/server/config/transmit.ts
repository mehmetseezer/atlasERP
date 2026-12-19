/**
 * Transmit (SSE) yapılandırması — PDF 14.5. Faz A'da tek süreç olduğu için taşıyıcı (Redis/MQTT)
 * yoktur; kanallar ve yetkilendirme http/realtime.ts'tedir.
 */
import { defineConfig } from '@adonisjs/transmit'

export default defineConfig({
  // Proxy'lerin boşta bağlantıyı kesmemesi için
  pingInterval: '30s',
  transport: null,
})
