/**
 * Kayar Pencere (Sliding Window) Rate Limiter
 * In-memory, process içi — üretimde Redis ile değiştirilebilir
 */

interface WindowEntry {
  count: number
  windowStart: number // ms epoch
}

export class RateLimiter {
  private windows: Map<string, WindowEntry> = new Map()
  private readonly windowMs = 60_000 // 1 dakika

  /**
   * İstek hakkı kontrolü.
   * @returns true → istek kabul edilebilir, false → limit aşıldı
   */
  check(key: string, limitPerMinute: number): boolean {
    const now = Date.now()
    const entry = this.windows.get(key)

    if (!entry || now - entry.windowStart >= this.windowMs) {
      // Yeni pencere başlat
      this.windows.set(key, { count: 1, windowStart: now })
      return true
    }

    if (entry.count >= limitPerMinute) {
      return false
    }

    entry.count++
    return true
  }

  /**
   * Belirli key için kalan istek hakkını döndürür
   */
  remaining(key: string, limitPerMinute: number): number {
    const now = Date.now()
    const entry = this.windows.get(key)

    if (!entry || now - entry.windowStart >= this.windowMs) {
      return limitPerMinute
    }

    return Math.max(0, limitPerMinute - entry.count)
  }

  /**
   * Bellek temizliği — eski pencereleri siler (periyodik çalıştırılabilir)
   */
  cleanup(): void {
    const now = Date.now()
    for (const [key, entry] of this.windows.entries()) {
      if (now - entry.windowStart >= this.windowMs * 2) {
        this.windows.delete(key)
      }
    }
  }
}

export const rateLimiter = new RateLimiter()
export default rateLimiter
