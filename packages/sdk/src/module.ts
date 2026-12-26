import type { Token } from '@atlas/kernel'
import type { ModuleManifest } from './manifest.ts'
import type { CommandBus, CommandHandlerRegistration, QueryBus, QueryHandlerRegistration } from './messages.ts'
import type { HttpRegistry, NavigationRegistry } from './http.ts'
import type { EventRegistries } from './consumers.ts'
import type { LucidModel } from './models.ts'
import type { SequenceRegistry } from './sequences.ts'
import type { JobRegistry } from './jobs.ts'
import type { ExtensionRegistry } from './extensions.ts'
import type { ParameterRegistry } from './parameters.ts'
import type { IdentityRegistry } from './identity.ts'
import type { AdministrationRegistry } from './administration.ts'
import type { CustomFieldRegistry } from './custom-fields.ts'
import type { WidgetRegistry } from './widgets.ts'

export type SqlValue = string | number | bigint | null

export type TableRow = Record<string, SqlValue>
export type TableWhere<R extends TableRow> = Partial<{ [K in keyof R]: R[K] }>

/** Tek kolon koşulu: eşitlik, listeden biri, hiçbiri (boş değer uyar), eşit değil, aralık (alt sınır dahil, üst sınır hariç) ya da "ile başlar" (Türkçe büyük/küçük harf ayrılmaz) */
export type ColumnCondition<V> = V | { readonly in: readonly V[] } | { readonly notIn: readonly V[] } | { readonly not: V } | { readonly from?: V; readonly before?: V } | { readonly startsWith: string }
export type TableFilter<R extends TableRow> = { readonly [K in keyof R]?: ColumnCondition<R[K]> }

/** Liste ekranının sorgusu: süzgeç, sıralama ve sayfa veritabanında uygulanır. */
export interface TableQuery<R extends TableRow> {
  readonly where?: TableFilter<R>
  /** Her grup için süzgeçlerden en az biri tutmalı (kayıt görme kuralı gibi); boş grup hiçbir satırla eşleşmez */
  readonly anyOf?: ReadonlyArray<ReadonlyArray<TableFilter<R>>>
  /** Üçüncü değer `text` ise Türkçe alfabeye göre sıralanır */
  readonly orderBy?: ReadonlyArray<readonly [keyof R & string, 'asc' | 'desc', 'text'?]>
  readonly limit?: number
  readonly offset?: number
}

/**
 * Modülün kendi tablosuna kapsamlı erişim (PDF 7.6; Lucid query builder
 * üzerinde). Company kapsamlı tablolarda company_id bağlamdan gelir; yazma
 * yalnızca bus'ın açtığı Unit of Work içinde yapılabilir. Ham SQL modüllere
 * açılmaz. Zengin modeller için `ctx.data.model()` kullanılır.
 */
export interface ScopedTable<R extends TableRow> {
  readonly table: string
  find(
    where?: TableWhere<R>,
    options?: {
      orderBy?: Array<[keyof R & string, 'asc' | 'desc']>
      limit?: number
      offset?: number
    }
  ): Promise<R[]>
  findOne(where: TableWhere<R>): Promise<R | undefined>
  count(where?: TableWhere<R>): Promise<number>
  /** Eşitlik dışındaki koşullarla okuma (liste ekranları; `tablePage` ile sayfalanır) */
  select(query: TableQuery<R>): Promise<R[]>
  /** `select` koşullarına uyan satır sayısı; sıralama ve sayfa sayılmaz */
  total(query: TableQuery<R>): Promise<number>
  insert(row: R): Promise<void>
  update(where: TableWhere<R>, patch: Partial<R>): Promise<number>
  /**
   * Optimistic concurrency (PDF 7.3): tabloda `version INTEGER NOT NULL`
   * kolonu olmalı. Beklenen version tutmazsa ConcurrencyError; yeni version'ı döner.
   */
  updateVersioned(where: TableWhere<R>, expectedVersion: number, patch: Partial<R>): Promise<number>
  /** Yazma transaction'ında satırı kilitleyerek okur (SQLite'ta tek yazar kilidi yeterli). */
  lockForUpdate(where: TableWhere<R>): Promise<R | undefined>
  delete(where: TableWhere<R>): Promise<number>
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
  /** Kurulumdaki bütün izinler (rol düzenleme ekranı için; çağrı anında kayıtlı olanlar). */
  list(): ReadonlyArray<{
    readonly name: string
    readonly owner: string
    readonly label?: string
  }>
}

export interface TableOptions<R extends TableRow> {
  /**
   * Veritabanında şifreli duran metin kolonları (PDF 8.9). Yazarken şifrelenir, okurken açılır; açık metin
   * kalmış değerler modül açılırken şifrelenir. `index` tam eşitlik araması için kör indeksin yazıldığı kolondur;
   * verilmezse kolon aranamaz. Ön ek araması ve sıralama yapılamaz; güncellemede koşul `id` içermelidir.
   */
  readonly sealed?: { readonly [K in keyof R & string]?: { readonly index?: string } }
}

export interface DataAccess {
  /** Manifest'in data.tables alanında bildirilmiş bir tabloya erişim. */
  table<R extends TableRow>(name: string, options?: TableOptions<R>): ScopedTable<R>
  /**
   * Lucid modelini modül kapsamına bağlar (tablo manifest'te bildirilmiş
   * olmalı): company/user kapsamı, aktif Unit of Work ve `version` kolonu
   * varsa optimistic concurrency otomatik uygulanır. Aynı sınıfı döner.
   */
  model<M extends LucidModel>(Model: M): M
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
  /** Ana sayfa bileşenleri (ADR-0035); route'lardan sonra kaydedilir. */
  readonly widgets: WidgetRegistry
  /** Belge numara serileri (core_sequences). */
  readonly sequences: SequenceRegistry
  /** Arka plan işleri ve zamanlanmış işler. */
  readonly jobs: JobRegistry
  /** Genişleme noktaları: kendi noktalarını bildirme ve başka modüllere katkı. */
  readonly extensions: ExtensionRegistry
  /** Tarihli parametre tanımları (varsayılan dönem değerleriyle). */
  readonly parameters: ParameterRegistry
  /** Özel alan hedefleri: kurumun alan ekleyebileceği kayıt türleri (ADR-0010). */
  readonly customFields: CustomFieldRegistry
  /** Yalnızca 'identity' kabiliyeti bildirilmişse: kimlik sağlayıcıyı bağlar. */
  readonly identity: IdentityRegistry
  /** Yalnızca 'administration' kabiliyeti ve core güveniyle: numara serileri, modüller, denetim kaydı. */
  readonly administration: AdministrationRegistry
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
