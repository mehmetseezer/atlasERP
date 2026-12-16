import type { Token } from '@atlas/kernel'
import type { ModuleManifest } from './manifest.ts'
import type {
  CommandBus,
  CommandHandlerRegistration,
  QueryBus,
  QueryHandlerRegistration,
} from './messages.ts'
import type { HttpRegistry, NavigationRegistry } from './http.ts'
import type { EventRegistries } from './consumers.ts'

export type SqlValue = string | number | bigint | null

export type TableRow = Record<string, SqlValue>
export type TableWhere<R extends TableRow> = Partial<{ [K in keyof R]: R[K] }>

/**
 * Modülün kendi tablosuna kapsamlı erişim (PDF 7.6). Company kapsamlı
 * tablolarda company_id bağlamdan gelir; yazma yalnızca bus'ın açtığı
 * Unit of Work içinde yapılabilir. Ham SQL modüllere açılmaz.
 */
export interface ScopedTable<R extends TableRow> {
  readonly table: string
  find(where?: TableWhere<R>, options?: { orderBy?: Array<[keyof R & string, 'asc' | 'desc']>; limit?: number; offset?: number }): R[]
  findOne(where: TableWhere<R>): R | undefined
  count(where?: TableWhere<R>): number
  insert(row: R): void
  update(where: TableWhere<R>, patch: Partial<R>): number
  /**
   * Optimistic concurrency (PDF 7.3): tabloda `version INTEGER NOT NULL`
   * kolonu olmalı. Beklenen version tutmazsa ConcurrencyError; yeni version'ı döner.
   */
  updateVersioned(where: TableWhere<R>, expectedVersion: number, patch: Partial<R>): number
  /** Yazma transaction'ında satırı kilitleyerek okur (SQLite'ta tek yazar kilidi yeterli). */
  lockForUpdate(where: TableWhere<R>): R | undefined
  delete(where: TableWhere<R>): number
}

export interface ModuleLogger {
  debug(message: string, fields?: Record<string, unknown>): void
  info(message: string, fields?: Record<string, unknown>): void
  warn(message: string, fields?: Record<string, unknown>): void
  error(message: string, fields?: Record<string, unknown>): void
}

export interface ServiceRegistry {
  /** Modül scope'una özel servis. */
  register<T>(token: Token<T>, factory: (services: ServiceResolver) => T): void
  /** Diğer modüllerin boot aşamasında çözebileceği public servis (contracts yüzeyi). */
  expose<T>(token: Token<T>, factory: (services: ServiceResolver) => T): void
}

export interface ServiceResolver {
  resolve<T>(token: Token<T>): T
  resolveOptional<T>(token: Token<T>): T | undefined
}

export interface CommandRegistry {
  register<I, O>(registration: CommandHandlerRegistration<I, O>): void
}

export interface QueryRegistry {
  register<I, O>(registration: QueryHandlerRegistration<I, O>): void
}

export interface PermissionRegistry {
  /** Manifest'te bildirilmiş bir izni etiketiyle kaydeder. */
  define(permission: string, options?: { label?: string; description?: string }): void
}

export interface DataAccess {
  /** Manifest'in data.tables alanında bildirilmiş bir tabloya erişim. */
  table<R extends TableRow>(name: string): ScopedTable<R>
}

/**
 * PDF 3.10 taslağının uygulanan alt kümesi (Aşama 2-5). `http` ve
 * `navigation` yalnızca manifest'te 'routes' / 'navigation' kabiliyeti
 * bildirilmişse kullanılabilir; 'views' bildiren modülün resources/views
 * klasörü '<modül>::' Edge diski olarak bağlanır.
 */
export interface RegisterContext {
  readonly manifest: ModuleManifest
  readonly logger: ModuleLogger
  readonly services: ServiceRegistry
  readonly commands: CommandRegistry
  readonly queries: QueryRegistry
  readonly permissions: PermissionRegistry
  readonly data: DataAccess
  readonly http: HttpRegistry
  readonly navigation: NavigationRegistry
  /** Yalnızca 'events' kabiliyeti bildirilmişse; adlar manifest events alanıyla tutarlı olmalı (PDF 3.10, 6). */
  readonly events: EventRegistries
}

export interface BootContext {
  readonly manifest: ModuleManifest
  readonly logger: ModuleLogger
  /** Kendi servisleri + bağımlı olunan modüllerin public servisleri. */
  readonly services: ServiceResolver
  readonly commands: CommandBus
  readonly queries: QueryBus
  /** Optional bağımlılık yüklü ve READY mi? */
  isModuleAvailable(moduleId: string): boolean
}

export interface ShutdownContext {
  readonly manifest: ModuleManifest
  readonly logger: ModuleLogger
}

export interface ModuleDefinition {
  register(ctx: RegisterContext): void | Promise<void>
  boot?(ctx: BootContext): void | Promise<void>
  shutdown?(ctx: ShutdownContext): void | Promise<void>
}

export function defineModule(definition: ModuleDefinition): ModuleDefinition {
  return definition
}

export function isModuleDefinition(value: unknown): value is ModuleDefinition {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { register?: unknown }).register === 'function' &&
    ['boot', 'shutdown'].every((k) => {
      const fn = (value as Record<string, unknown>)[k]
      return fn === undefined || typeof fn === 'function'
    })
  )
}
