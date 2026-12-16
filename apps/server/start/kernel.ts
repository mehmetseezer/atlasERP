/**
 * L5 composition root: Kernel kurulumu ve modül yükleme (PDF 3.3).
 *
 * Sıra: 1 Config → 2 Foundation → 3 Veritabanı → 4-8 Module Runtime
 * (Discovery, Validation, Resolution, Registration, Boot) → 9 READY.
 * Kapanış ters sırayla: modüller (ters topolojik) → veritabanı en son.
 */
import { mkdirSync } from 'node:fs'
import { dirname, isAbsolute, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Clock } from '@atlas/kernel'
import {
  Container,
  ExecutionContext,
  FoundationTokens,
  Kernel,
  Logger,
  SystemClock,
  Token,
  UlidGenerator,
  loadConfig,
  type ConfigValues,
  type LogSink,
  type RuntimeProfile,
} from '@atlas/core-kernel'
import { DataTokens, SqliteDatabaseManager, TransactionManager, ensureCoreSchema } from '@atlas/core-data'
import {
  CompanyContextResolver,
  InMemoryIdentityStore,
  InMemoryMembershipStore,
  SqliteSessionStore,
  type IdentityStore,
  PermissionRegistry,
  PrincipalPermissionAuthorizer,
  SecurityTokens,
  type Authorizer,
  type MembershipStore,
} from '@atlas/core-security'
import {
  EventRegistry,
  MessageBus,
  MessagingTokens,
  OutboxDispatcher,
  SqliteOutboxStore,
} from '@atlas/core-messaging'
import {
  CORE_VERSION,
  MigrationRunner,
  ModuleInstallStore,
  ModuleRuntime,
  PresentationRegistry,
  RuntimeTokens,
} from '@atlas/core-runtime'
import { SDK_VERSION } from '@atlas/sdk'
import { appConfigSchema } from '../config/atlas.ts'

export type AppConfig = ConfigValues<typeof appConfigSchema>
export const AppConfigToken = new Token<AppConfig>('app.config')

/** Depo kökü (apps/server/start → ../../..). */
export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

export interface CreateApplicationOptions {
  profile: RuntimeProfile
  env?: Record<string, string | undefined>
  /** Göreli yolların çözüleceği kök; varsayılan depo kökü. */
  rootDir?: string
  clock?: Clock
  logSink?: LogSink
  /** Base modülü gelene kadar üyelik deposu dışarıdan verilebilir (PDF 7.5, ADR-0008). */
  memberships?: MembershipStore
  /** Base modülü gelene kadar kimlik deposu dışarıdan verilebilir (PDF 8.5, ADR-0008). */
  identities?: IdentityStore
  authorizer?: Authorizer
}

export interface Application {
  readonly kernel: Kernel
  readonly container: Container
  readonly config: AppConfig
  readonly context: ExecutionContext
  readonly logger: Logger
  /** Kernel READY olduktan sonra erişilebilir. */
  readonly modules: () => ModuleRuntime
  readonly bus: () => MessageBus
  /** Yalnızca worker profilinde ya da gömülü worker açıkken başlatılır. */
  readonly dispatcher: () => OutboxDispatcher
  readonly database: () => SqliteDatabaseManager
}

export function createApplication(options: CreateApplicationOptions): Application {
  const rootDir = options.rootDir ?? REPO_ROOT
  const fromRoot = (p: string) => (isAbsolute(p) || p === ':memory:' ? p : resolve(rootDir, p))

  // 1) Config — eksik/hatalı değer başlangıcı burada durdurur
  const loaded = loadConfig(appConfigSchema, options.env ?? process.env)
  const config = loaded.values
  if (config.devLogin && config.env === 'production') {
    throw new Error('ATLAS_DEV_LOGIN üretimde açılamaz (PDF 8.1: güvenli varsayılanlar).')
  }

  // 2) Foundation
  const clock = options.clock ?? new SystemClock()
  const ids = new UlidGenerator(clock)
  const context = new ExecutionContext({ clock, ids })
  const logger = new Logger({
    level: config.logLevel,
    context,
    secretKeys: loaded.secretKeys,
    ...(options.logSink ? { sink: options.logSink } : {}),
  })
  const container = new Container()
  container.register(AppConfigToken, { useValue: config })
  container.register(FoundationTokens.Clock, { useValue: clock })
  container.register(FoundationTokens.Ids, { useValue: ids })
  container.register(FoundationTokens.ExecutionContext, { useValue: context })
  container.register(FoundationTokens.Logger, { useValue: logger })

  const kernel = new Kernel({ profile: options.profile, container, logger, stopTimeoutMs: config.shutdownTimeoutMs })
  logger.debug('yapılandırma yüklendi', { config: loaded.redacted() })

  // 3) Veritabanı: SQLite aç · PRAGMA · sağlık · core şeması
  kernel.use({
    name: 'database',
    start: () => {
      const filename = fromRoot(config.dbFile)
      if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true })
      const db = new SqliteDatabaseManager({
        filename,
        readers: config.dbReaders,
        busyTimeoutMs: config.dbBusyTimeoutMs,
        synchronous: config.dbSynchronous,
      })
      db.open()
      const health = db.health()
      if (!health.ok) throw new Error(`veritabanı sağlık kontrolü başarısız: ${JSON.stringify(health)}`)
      ensureCoreSchema(db.writer, () => clock.now())
      container.register(DataTokens.Database, { useValue: db })
      container.register(DataTokens.Transactions, {
        useValue: new TransactionManager({
          database: db,
          context,
          ids,
          onAfterCommitError: (error) => logger.error('afterCommit başarısız', { error }),
        }),
      })
    },
    stop: () => container.resolve(DataTokens.Database).close(),
  })

  // L3 Security: company context, yetki, izin kayıt defteri
  kernel.use({
    name: 'security',
    start: () => {
      const memberships = options.memberships ?? new InMemoryMembershipStore()
      container.register(SecurityTokens.Memberships, { useValue: memberships })
      container.register(SecurityTokens.CompanyContext, {
        useValue: new CompanyContextResolver({ memberships, context }),
      })
      container.register(SecurityTokens.Authorizer, {
        useValue: options.authorizer ?? new PrincipalPermissionAuthorizer(),
      })
      container.register(SecurityTokens.Permissions, { useValue: new PermissionRegistry() })
      container.register(SecurityTokens.Identities, { useValue: options.identities ?? new InMemoryIdentityStore() })
      container.register(SecurityTokens.Sessions, {
        useValue: new SqliteSessionStore({
          tx: container.resolve(DataTokens.Transactions),
          clock,
          idleTimeoutMs: config.sessionIdleMinutes * 60_000,
          absoluteTimeoutMs: config.sessionAbsoluteMinutes * 60_000,
        }),
      })
    },
  })

  // 4-8) Module Runtime
  kernel.use({
    name: 'modules',
    start: async () => {
      const tx = container.resolve(DataTokens.Transactions)
      const permissions = container.resolve(SecurityTokens.Permissions)
      let runtime: ModuleRuntime | undefined
      const manifestOf = (owner: string) => runtime?.registry.get(owner)?.manifest
      // PDF 6: yayım ve abonelik manifest'teki events alanıyla sınırlıdır
      const events = new EventRegistry({
        canPublish: (owner, name) => manifestOf(owner)?.events.publishes.some((e) => e.name === name) ?? false,
        canSubscribe: (owner, name) => manifestOf(owner)?.events.subscribes.includes(name) ?? false,
      })
      const bus = new MessageBus({
        context,
        tx,
        ids,
        logger,
        authorizer: container.resolve(SecurityTokens.Authorizer),
        events,
      })
      container.register(MessagingTokens.Events, { useValue: events })
      container.register(MessagingTokens.Bus, { useValue: bus })
      container.register(MessagingTokens.CommandBus, { useValue: bus })
      container.register(MessagingTokens.QueryBus, { useValue: bus })
      container.register(MessagingTokens.Outbox, { useValue: new SqliteOutboxStore({ tx }) })
      const presentation = new PresentationRegistry()
      container.register(RuntimeTokens.Presentation, { useValue: presentation })
      runtime = new ModuleRuntime({
        root: container,
        context,
        tx,
        bus,
        events,
        permissions,
        presentation,
        logger,
        roots: config.addonsPath.split(',').map((p) => fromRoot(p.trim())),
        coreVersion: CORE_VERSION,
        sdkVersion: SDK_VERSION,
        requiredModules: (config.requiredModules ?? '').split(',').map((s) => s.trim()).filter(Boolean),
        installStore: new ModuleInstallStore({ tx, context }),
        migrations: new MigrationRunner({ tx, context }),
        shutdownTimeoutMs: config.shutdownTimeoutMs,
      })
      container.register(RuntimeTokens.Modules, { useValue: runtime })
      await runtime.start()
    },
    stop: () => container.resolveOptional(RuntimeTokens.Modules)?.stop(),
  })

  // L3 Outbox dispatcher (PDF 3.2, 6.5): worker profilinde; Faz A'da http içinde gömülü de çalışabilir.
  // Modüllerden sonra başlar, onlardan önce durur.
  const runsDispatcher = options.profile === 'worker' || (options.profile === 'http' && config.embeddedWorker)
  kernel.use({
    name: 'outbox-dispatcher',
    start: () => {
      const bus = container.resolve(MessagingTokens.Bus)
      const dispatcher = new OutboxDispatcher({
        store: container.resolve(MessagingTokens.Outbox),
        events: container.resolve(MessagingTokens.Events),
        tx: container.resolve(DataTokens.Transactions),
        context,
        commands: bus,
        queries: bus,
        ids,
        logger,
        pollIntervalMs: config.outboxPollMs,
        batchSize: config.outboxBatchSize,
        leaseMs: config.outboxLeaseMs,
        maxAttempts: config.outboxMaxAttempts,
        backoffBaseMs: config.outboxBackoffBaseMs,
        backoffMaxMs: config.outboxBackoffMaxMs,
      })
      container.register(MessagingTokens.Dispatcher, { useValue: dispatcher })
      if (runsDispatcher) dispatcher.start()
    },
    stop: () => container.resolveOptional(MessagingTokens.Dispatcher)?.stop(),
  })

  return {
    kernel,
    container,
    config,
    context,
    logger,
    modules: () => container.resolve(RuntimeTokens.Modules),
    bus: () => container.resolve(MessagingTokens.Bus),
    dispatcher: () => container.resolve(MessagingTokens.Dispatcher),
    database: () => container.resolve(DataTokens.Database),
  }
}
