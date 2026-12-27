import { ServiceUnavailableError, __ } from '@atlas/kernel'

/** Yazma kilidi süre içinde alınamadı: istek tekrarlanabilir (503). */
export class LockTimeoutError extends ServiceUnavailableError {
  override readonly code: string = 'WRITE_LOCK_TIMEOUT'
}

/**
 * FIFO async kilit. SQLite tek yazarlıdır; yazma transaction'ları bu kuyrukta
 * serileştirilir, böylece çakışma hata değil bekleme üretir (PDF 7.2).
 * Kuyruk derinliği ve bekleme süresi metrik olarak okunabilir (PDF 7.7).
 */
export class AsyncMutex {
  #locked = false
  readonly #waiters: Array<() => void> = []
  #totalWaitMs = 0
  #acquisitions = 0
  #maxWaitMs = 0
  #timeouts = 0
  #heldSince: number | undefined

  get queueDepth(): number {
    return this.#waiters.length
  }

  get locked(): boolean {
    return this.#locked
  }

  get metrics(): {
    queueDepth: number
    acquisitions: number
    avgWaitMs: number
    maxWaitMs: number
    timeouts: number
    heldForMs: number
  } {
    return {
      queueDepth: this.#waiters.length,
      acquisitions: this.#acquisitions,
      avgWaitMs: this.#acquisitions === 0 ? 0 : this.#totalWaitMs / this.#acquisitions,
      maxWaitMs: this.#maxWaitMs,
      timeouts: this.#timeouts,
      heldForMs: this.#heldSince === undefined ? 0 : performance.now() - this.#heldSince,
    }
  }

  /**
   * Kilidi alır. `timeoutMs` verilirse ve kilit bu sürede boşalmazsa bekleyen
   * kuyruktan çıkarılır ve LockTimeoutError fırlatılır; takılan bir
   * transaction diğer yazmaları süresiz bekletemez.
   */
  async acquire(options: { timeoutMs?: number } = {}): Promise<() => void> {
    const requestedAt = performance.now()
    if (this.#locked) {
      await new Promise<void>((resolve, reject) => {
        const waiter = () => {
          if (timer) clearTimeout(timer)
          resolve()
        }
        const timeoutMs = options.timeoutMs
        const timer =
          timeoutMs !== undefined && timeoutMs > 0
            ? setTimeout(() => {
                const index = this.#waiters.indexOf(waiter)
                if (index !== -1) this.#waiters.splice(index, 1)
                this.#timeouts++
                reject(
                  new LockTimeoutError(__('Yazma kilidi {timeoutMs} ms içinde alınamadı.', { timeoutMs }), {
                    details: { timeoutMs, queueDepth: this.#waiters.length, heldForMs: this.metrics.heldForMs },
                    retryAfterSeconds: 1,
                  })
                )
              }, timeoutMs)
            : undefined
        this.#waiters.push(waiter)
      })
    }
    this.#locked = true
    this.#heldSince = performance.now()
    const waited = performance.now() - requestedAt
    this.#acquisitions++
    this.#totalWaitMs += waited
    this.#maxWaitMs = Math.max(this.#maxWaitMs, waited)
    let released = false
    return () => {
      if (released) return
      released = true
      this.#heldSince = undefined
      const next = this.#waiters.shift()
      if (next) next()
      else this.#locked = false
    }
  }

  async runExclusive<T>(fn: () => Promise<T> | T, options: { timeoutMs?: number } = {}): Promise<T> {
    const release = await this.acquire(options)
    try {
      return await fn()
    } finally {
      release()
    }
  }
}
