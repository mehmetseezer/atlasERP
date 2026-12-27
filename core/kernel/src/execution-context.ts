import { AsyncLocalStorage } from 'node:async_hooks'
import {
  AuthenticationError,
  InfrastructureError,
  MissingCompanyContextError,
  type Clock,
  type DisplayPreferences,
  type IdGenerator,
  type Principal,
  __,
} from '@atlas/kernel'
import { SystemClock } from './clock.ts'
import { UlidGenerator } from './ulid.ts'

/**
 * Aktif transaction'ın Foundation'daki opak görünümü. Somut Unit of Work
 * L2'de (core-data) tanımlanır; L1 yalnızca taşır (PDF 7.7).
 */
export interface ActiveTransaction {
  readonly id: string
  readonly readOnly: boolean
}

/** PDF 3.4 "Execution Context alanları". */
export interface ExecutionState {
  readonly correlationId: string
  readonly principal: Principal | undefined
  readonly companyId: string | undefined
  readonly uow: ActiveTransaction | undefined
  readonly locale: string
  readonly timezone: string
  /** Kullanıcının seçtiği sayı, tarih ve liste biçimi (ADR-0065) */
  readonly display: DisplayPreferences | undefined
  readonly clock: Clock
  /** İsteği yapan istemci (audit için; HTTP katmanı doldurur). */
  readonly client: ClientInfo | undefined
}

export interface ClientInfo {
  readonly ip: string | undefined
  readonly userAgent: string | undefined
}

export type ExecutionInit = Partial<ExecutionState>

export interface ExecutionContextOptions {
  clock?: Clock
  ids?: IdGenerator
  defaultLocale?: string
  defaultTimezone?: string
}

/**
 * İstek/iş bağlamını AsyncLocalStorage ile taşır. Bir HTTP isteği, kuyruk işi
 * veya CLI komutu `run()` ile bağlam açar; alt çağrılar `get()` ile okur.
 * Bağlam dışı veri erişimi reddedilir.
 */
export class ExecutionContext {
  readonly #storage = new AsyncLocalStorage<ExecutionState>()
  readonly #clock: Clock
  readonly #ids: IdGenerator
  readonly #defaultLocale: string
  readonly #defaultTimezone: string

  constructor(options: ExecutionContextOptions = {}) {
    this.#clock = options.clock ?? new SystemClock()
    this.#ids = options.ids ?? new UlidGenerator(this.#clock)
    this.#defaultLocale = options.defaultLocale ?? 'tr-TR'
    this.#defaultTimezone = options.defaultTimezone ?? 'Europe/Istanbul'
  }

  /** Yeni bir kök bağlam açar. Mevcut bağlam varsa devralınmaz. */
  run<T>(init: ExecutionInit, fn: () => T): T {
    const state: ExecutionState = Object.freeze({
      correlationId: init.correlationId ?? this.#ids.next(),
      principal: init.principal,
      companyId: init.companyId,
      uow: init.uow,
      locale: init.locale ?? this.#defaultLocale,
      timezone: init.timezone ?? this.#defaultTimezone,
      display: init.display,
      clock: init.clock ?? this.#clock,
      client: init.client,
    })
    return this.#storage.run(state, fn)
  }

  /** Mevcut bağlamı belirtilen alanlarla genişleterek alt bağlam açar. */
  fork<T>(patch: ExecutionInit, fn: () => T): T {
    const parent = this.get()
    return this.#storage.run(Object.freeze({ ...parent, ...patch }), fn)
  }

  current(): ExecutionState | undefined {
    return this.#storage.getStore()
  }

  get(): ExecutionState {
    const state = this.#storage.getStore()
    if (!state) {
      throw new InfrastructureError('Execution Context dışında çalışma reddedildi.')
    }
    return state
  }

  requireCompanyId(): string {
    const companyId = this.#storage.getStore()?.companyId
    if (!companyId) throw new MissingCompanyContextError()
    return companyId
  }

  requirePrincipal(): Principal {
    const principal = this.#storage.getStore()?.principal
    if (!principal) throw new AuthenticationError(__('Kimliği doğrulanmış bir principal gerekli.'))
    return principal
  }

  /** Bağlamın saati; bağlam dışında sistem saati. */
  now(): Date {
    return (this.#storage.getStore()?.clock ?? this.#clock).now()
  }
}
