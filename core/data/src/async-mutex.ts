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

  get queueDepth(): number {
    return this.#waiters.length
  }

  get locked(): boolean {
    return this.#locked
  }

  get metrics(): { queueDepth: number; acquisitions: number; avgWaitMs: number; maxWaitMs: number } {
    return {
      queueDepth: this.#waiters.length,
      acquisitions: this.#acquisitions,
      avgWaitMs: this.#acquisitions === 0 ? 0 : this.#totalWaitMs / this.#acquisitions,
      maxWaitMs: this.#maxWaitMs,
    }
  }

  async acquire(): Promise<() => void> {
    const requestedAt = performance.now()
    if (this.#locked) {
      await new Promise<void>((resolve) => this.#waiters.push(resolve))
    }
    this.#locked = true
    const waited = performance.now() - requestedAt
    this.#acquisitions++
    this.#totalWaitMs += waited
    this.#maxWaitMs = Math.max(this.#maxWaitMs, waited)
    let released = false
    return () => {
      if (released) return
      released = true
      const next = this.#waiters.shift()
      if (next) next()
      else this.#locked = false
    }
  }

  async runExclusive<T>(fn: () => Promise<T> | T): Promise<T> {
    const release = await this.acquire()
    try {
      return await fn()
    } finally {
      release()
    }
  }
}
