import { Worker } from 'node:worker_threads'

export interface ReadThreadOptions {
  readonly filename: string
  readonly busyTimeoutMs: number
}

/** `sql: null` bağlantıyı kapatır. */
export interface ReadThreadRequest {
  readonly id: number
  readonly sql: string | null
  readonly bindings: readonly unknown[]
}

export interface ReadThreadReply {
  readonly id: number
  readonly rows?: unknown[]
  readonly changes?: number
  readonly lastInsertRowid?: number | bigint
  readonly error?: { readonly message: string; readonly code?: string }
}

interface Waiter {
  resolve(reply: ReadThreadReply): void
  reject(error: Error): void
}

/**
 * Ayrı iş parçacığındaki salt-okunur bağlantı (ADR-0056). better-sqlite3 senkrondur: sorgu, çalıştığı iş parçacığını
 * bitene kadar durdurur. Okuma havuzunun bağlantıları bu sınıf olunca ağır rapor web isteklerini bekletmez.
 */
export class ReadThread {
  readonly readonly = true
  /** Knex havuzu bu alan doluysa bağlantıyı atar ve yenisini açar. */
  __knex__disposed: Error | undefined
  readonly #worker: Worker
  readonly #waiting = new Map<number, Waiter>()
  #nextId = 1

  private constructor(options: ReadThreadOptions) {
    // Ana sürecin yükleyicileri (hot-hook) iş parçacığına taşınmaz.
    this.#worker = new Worker(new URL('./read-thread-worker.ts', import.meta.url), { workerData: options, execArgv: [] })
    this.#worker.on('message', (reply: ReadThreadReply) => this.#settle(reply))
    this.#worker.on('error', (error: Error) => this.#fail(error))
    this.#worker.on('exit', () => this.#fail(new Error('okuma iş parçacığı kapandı')))
  }

  static async open(options: ReadThreadOptions): Promise<ReadThread> {
    const thread = new ReadThread(options)
    await thread.#wait(0)
    return thread
  }

  async query(sql: string, bindings: readonly unknown[]): Promise<ReadThreadReply> {
    if (this.__knex__disposed) throw this.__knex__disposed
    const id = this.#nextId++
    const reply = this.#wait(id)
    this.#worker.postMessage({ id, sql, bindings } satisfies ReadThreadRequest)
    return reply
  }

  async close(): Promise<void> {
    if (this.__knex__disposed) return
    const exited = new Promise<void>((resolve) => this.#worker.once('exit', () => resolve()))
    this.#worker.ref()
    this.#worker.postMessage({ id: 0, sql: null, bindings: [] } satisfies ReadThreadRequest)
    await exited
  }

  /** Yanıt beklenirken süreci açık tutar; boştaki iş parçacığı sürecin kapanmasını engellemez. */
  #wait(id: number): Promise<ReadThreadReply> {
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject })
      this.#worker.ref()
    })
  }

  #settle(reply: ReadThreadReply): void {
    const waiter = this.#waiting.get(reply.id)
    if (!waiter) return
    this.#waiting.delete(reply.id)
    if (this.#waiting.size === 0) this.#worker.unref()
    if (reply.error) waiter.reject(Object.assign(new Error(reply.error.message), reply.error.code ? { code: reply.error.code } : {}))
    else waiter.resolve(reply)
  }

  #fail(error: Error): void {
    this.__knex__disposed ??= error
    for (const { reject } of this.#waiting.values()) reject(error)
    this.#waiting.clear()
  }
}
