import { InfrastructureError } from '@atlas/kernel'
import type { ExecutionContext } from '@atlas/core-kernel'
import type { CacheAccess } from '@atlas/sdk'

interface Entry {
  value: unknown
  expiresAt: number
}

/**
 * Süreç içi LRU önbellek (PDF: Cache). Anahtarlar `<modül>|<şirket>|<anahtar>` biçiminde
 * kapsamlanır; şirket bağlamı olmadan şirket verisi önbelleğe alınamaz (PDF 7.5).
 * Tek instance (Faz A) için yeterlidir; çok instance'ta yerini paylaşılan önbellek alır.
 */
export class CacheService {
  readonly #map = new Map<string, Entry>()
  readonly #max: number
  readonly #context: ExecutionContext
  readonly #pending = new Map<string, Promise<unknown>>()

  constructor(options: { context: ExecutionContext; maxEntries?: number }) {
    this.#context = options.context
    this.#max = options.maxEntries ?? 10_000
  }

  get size(): number {
    return this.#map.size
  }

  /** Bir modülün (veya bir şirketin) bütün kayıtlarını siler. */
  clear(owner?: string, companyId?: string): void {
    if (!owner) return this.#map.clear()
    const prefix = companyId === undefined ? `${owner}|` : `${owner}|${companyId}|`
    for (const key of [...this.#map.keys()]) if (key.startsWith(prefix)) this.#map.delete(key)
  }

  accessFor(owner: string): CacheAccess {
    const scoped = (key: string) => {
      if (!key || key.length > 500) throw new InfrastructureError('Önbellek anahtarı 1-500 karakter olmalı.')
      return `${owner}|${this.#context.current()?.companyId ?? '-'}|${key}`
    }
    return {
      get: <T>(key: string) => this.#get(scoped(key)) as T | undefined,
      set: <T>(key: string, value: T, ttlMs: number) => this.#set(scoped(key), value, ttlMs),
      delete: (key: string) => void this.#map.delete(scoped(key)),
      getOrSet: async <T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> => {
        const k = scoped(key)
        const hit = this.#get(k)
        if (hit !== undefined) return hit as T
        // aynı anahtar için eşzamanlı yüklemeler tek yüklemede birleşir
        const running = this.#pending.get(k)
        if (running) return running as Promise<T>
        const p = load()
          .then((value) => {
            this.#set(k, value, ttlMs)
            return value
          })
          .finally(() => this.#pending.delete(k))
        this.#pending.set(k, p)
        return p
      },
    }
  }

  #get(key: string): unknown {
    const e = this.#map.get(key)
    if (!e) return undefined
    if (e.expiresAt <= this.#context.now().getTime()) {
      this.#map.delete(key)
      return undefined
    }
    this.#map.delete(key)
    this.#map.set(key, e) // LRU: en son kullanılan sona
    return e.value
  }

  #set(key: string, value: unknown, ttlMs: number): void {
    if (!(ttlMs > 0)) throw new InfrastructureError('Önbellek süresi pozitif olmalı.')
    if (value === undefined) throw new InfrastructureError('undefined önbelleğe alınamaz.')
    this.#map.delete(key)
    this.#map.set(key, { value, expiresAt: this.#context.now().getTime() + ttlMs })
    while (this.#map.size > this.#max) this.#map.delete(this.#map.keys().next().value!)
  }
}
