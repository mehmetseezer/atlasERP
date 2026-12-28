/**
 * L5 composition root: Kernel kurulumu ve modül yükleme (PDF 3.3).
 *
 * Sıra: 1 Config → 2 Foundation → 3 Veritabanı → 4-8 Module Runtime
 * (Discovery, Validation, Resolution, Registration, Boot) → 9 READY.
 * Kapanış ters sırayla: modüller (ters topolojik) → veritabanı en son.
 */
import { __, installPreferences, installTranslator } from '@atlas/kernel'
import { mkdirSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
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
import {
  DataTokens,
  ScopedModelAdapter,
  SqliteDatabaseManager,
  TransactionManager,
  ensureCoreSchema,
} from '@atlas/core-data'
import {
  CompanyContextResolver,
  InMemoryIdentityStore,
  LoginThrottle,
  InMemoryMembershipStore,
  SqliteSessionStore,
  type IdentityStore,
  PermissionRegistry,
  IdentityBridge,
  CredentialStore,
  SecurityTokens,
  AuditService,
  FieldCipher,
  ProtectionProvider,
  SecretStore,
  ApiTokenStore,
  parseFieldKeys,
  type Authorizer,
  type MembershipStore,
} from '@atlas/core-security'
import { EventRegistry, MessageBus, MessagingTokens, OutboxDispatcher, SqliteOutboxStore } from '@atlas/core-messaging'
import { HealthRegistry, Metrics, ObservabilityTokens } from '@atlas/core-observability'
import {
  CORE_VERSION,
  MigrationRunner,
  ModuleInstallStore,
  ModuleRuntime,
  PresentationRegistry,
  RuntimeTokens,
  type IdentityHost,
} from '@atlas/core-runtime'
import { SDK_VERSION } from '@atlas/sdk'
import {
  ActivityService,
  CorrespondenceService,
  PublicLinkService,
  ExtensionRegistry,
  FileService,
  UserPhotoService,
  BackupService,
  PasswordService,
  JobQueue,
  JobWorker,
  CacheService,
  LocalBlobStore,
  MailGateway,
  NotificationMailer,
  NotificationService,
  ParameterStore,
  SavedViewService,
  TourService,
  LocaleService,
  PreferenceService,
  TranslationCatalog,
  CustomFieldService,
  Scheduler,
  SequenceService,
  ServicesTokens,
  type MailTransport,
} from '@atlas/core-services'
import { createMailTransport } from './mail.ts'
import { PdfmakeRenderer } from './pdf.ts'
import { ImapMailboxReader } from './mailbox.ts'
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
  /** YALNIZCA GELİŞTİRME: tüm izinlere sahip geliştirici kimliği (ATLAS_DEV_LOGIN). */
  devLogin?: { userId: string; companyId: string }
  /** Bildirim e-postası taşıyıcısı (testler bellek taşıyıcısı verir); verilmezse config'ten kurulur. */
  mailTransport?: MailTransport
  /** Süreci yeniden başlatır (bin/supervise.ts altında); modül aç/kapat ekranı kullanır. */
  restart?: () => void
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
  /** PDF 10.3 Operations: sağlık kontrolleri ve süreç içi metrikler. */
  readonly health: HealthRegistry
  readonly metrics: Metrics
  /** Yapılandırmadan çözülmüş mutlak yollar (kernel açılmadan da kullanılabilir; örn. db:restore). */
  readonly paths: { readonly database: string; readonly backups: string; readonly storage: string }
}

const DAY_MS = 24 * 60 * 60 * 1000

/** Kimlik sağlayıcıyı köprüye bağlar; sağlayıcıya yalnızca parola yazma/oturum kapatma verilir. */
function identityHost(container: Container): IdentityHost {
  const bridge = container.resolve(SecurityTokens.IdentityBridge)
  return {
    provide(owner, provider) {
      bridge.provide(owner, provider)
      const credentials = container.resolve(SecurityTokens.Credentials)
      return {
        setPassword: async (userId, password, options) => {
          const user = await provider.findUser(userId)
          await credentials.setPassword(userId, password, { ...options, ...(user ? { email: user.email } : {}) })
        },
        hasPassword: (userId) => credentials.hasPassword(userId),
        revokeSessions: async (userId) => {
          await container.resolve(SecurityTokens.Sessions).destroyByUser(userId)
        },
      }
    },
    removeOwner: (owner) => bridge.removeOwner(owner),
  }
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
  if (config.moduleBuilder && config.env === 'production') {
    throw new Error('ATLAS_MODULE_BUILDER üretimde açılamaz: module builder kaynak kod yazan bir geliştirici aracıdır.')
  }

  // 2) Foundation
  const clock = options.clock ?? new SystemClock()
  const ids = new UlidGenerator(clock)
  const translations = new TranslationCatalog()
  for (const dir of ['packages/ui', 'apps/server']) translations.load('platform', join(REPO_ROOT, dir, 'i18n'))
  const context = new ExecutionContext({ clock, ids, defaultLocale: config.defaultLocale })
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
  const metrics = new Metrics()
  const health = new HealthRegistry()
  container.register(ObservabilityTokens.Metrics, { useValue: metrics })
  container.register(ObservabilityTokens.Health, { useValue: health })

  const kernel = new Kernel({ profile: options.profile, container, logger, stopTimeoutMs: config.shutdownTimeoutMs })
  logger.debug('yapılandırma yüklendi', { config: loaded.redacted() })

  // 3) Veritabanı: SQLite aç · PRAGMA · sağlık · core şeması
  kernel.use({
    name: 'database',
    start: async () => {
      const filename = fromRoot(config.dbFile)
      if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true })
      const db = new SqliteDatabaseManager({
        filename,
        readers: config.dbReaders,
        busyTimeoutMs: config.dbBusyTimeoutMs,
        writeLockTimeoutMs: config.dbWriteLockTimeoutMs,
        synchronous: config.dbSynchronous,
        // Ağır sorgu web isteklerini ve worker zamanlayıcılarını durdurmasın (ADR-0056)
        readThreads: options.profile !== 'console',
      })
      await db.open()
      const dbHealth = await db.health()
      if (!dbHealth.ok) throw new Error(`veritabanı sağlık kontrolü başarısız: ${JSON.stringify(dbHealth)}`)
      await ensureCoreSchema(db, () => clock.now())
      container.register(DataTokens.Database, { useValue: db })
      health.register({
        name: 'database',
        critical: true,
        check: async () => {
          const h = await db.health()
          return { status: h.ok ? 'ok' : 'failed', details: h as unknown as Record<string, unknown> }
        },
      })
      // PDF 7.7: yazma kuyruğu derinliği ve bekleme süresi metrik olarak izlenir
      metrics.gauge(
        'atlas_db_write_queue_depth',
        __('Yazma kilidini bekleyen işlem sayısı'),
        () => db.writeLock.metrics.queueDepth
      )
      metrics.gauge(
        'atlas_db_write_wait_avg_ms',
        __('Yazma kilidi ortalama bekleme (ms)'),
        () => db.writeLock.metrics.avgWaitMs
      )
      metrics.gauge(
        'atlas_db_write_wait_max_ms',
        __('Yazma kilidi en uzun bekleme (ms)'),
        () => db.writeLock.metrics.maxWaitMs
      )
      metrics.gauge(
        'atlas_db_write_lock_timeouts_total',
        __('Zaman aşımına uğrayan yazma kilidi beklemeleri'),
        () => db.writeLock.metrics.timeouts
      )
      metrics.gauge(
        'atlas_db_write_lock_held_ms',
        __('Yazma kilidinin şu anki tutulma süresi (ms)'),
        () => db.writeLock.metrics.heldForMs
      )
      const tx = new TransactionManager({
        database: db,
        context,
        ids,
        onAfterCommitError: (error) => logger.error('afterCommit başarısız', { error }),
        slowTransactionMs: config.dbSlowTransactionMs,
        onSlowTransaction: (info) => logger.warn('yavaş yazma transaction’ı: diğer yazmalar bekledi', info),
      })
      container.register(DataTokens.Transactions, { useValue: tx })
      container.register(DataTokens.Models, { useValue: new ScopedModelAdapter({ database: db, tx, context }) })
    },
    stop: () => container.resolve(DataTokens.Database).close(),
  })

  // L3 Security: company context, yetki, izin kayıt defteri
  kernel.use({
    name: 'security',
    start: () => {
      const permissions = new PermissionRegistry()
      const bridge = new IdentityBridge({
        overrides: {
          ...(options.identities ? { identities: options.identities } : {}),
          ...(options.memberships ? { memberships: options.memberships } : {}),
          ...(options.authorizer ? { authorizer: options.authorizer } : {}),
        },
        fallback: { identities: new InMemoryIdentityStore(), memberships: new InMemoryMembershipStore() },
        ...(options.devLogin
          ? { dev: { ...options.devLogin, permissions: () => permissions.list().map((p) => p.name) } }
          : {}),
      })
      container.register(SecurityTokens.IdentityBridge, { useValue: bridge })
      container.register(SecurityTokens.Memberships, { useValue: bridge })
      container.register(SecurityTokens.CompanyContext, {
        useValue: new CompanyContextResolver({ memberships: bridge, context }),
      })
      container.register(SecurityTokens.Authorizer, { useValue: bridge })
      container.register(SecurityTokens.Permissions, { useValue: permissions })
      container.register(SecurityTokens.Identities, { useValue: bridge })
      container.register(SecurityTokens.Credentials, {
        useValue: new CredentialStore({ tx: container.resolve(DataTokens.Transactions), clock }),
      })
      container.register(SecurityTokens.Sessions, {
        useValue: new SqliteSessionStore({
          tx: container.resolve(DataTokens.Transactions),
          clock,
          idleTimeoutMs: config.sessionIdleMinutes * 60_000,
          absoluteTimeoutMs: config.sessionAbsoluteMinutes * 60_000,
        }),
      })
      container.register(SecurityTokens.LoginThrottle, {
        useValue: new LoginThrottle({
          clock,
          accountFreeAttempts: config.authAccountFreeAttempts,
          ipFreeAttempts: config.authIpFreeAttempts,
          baseLockMs: config.authBaseLockSeconds * 1000,
          maxLockMs: config.authMaxLockMinutes * 60_000,
          // PDF 8.5: kilitleme bildirimi audit'e yazılır (hesap adı yazılmaz, yalnızca türü ve süre).
          onLockout: (event) => {
            logger.warn('giriş denemeleri kilitlendi', {
              key: event.key,
              failures: event.failures,
              lockedForMs: event.lockedForMs,
            })
            void container
              .resolveOptional(SecurityTokens.Audit)
              ?.record({
                action: 'auth.lockout',
                outcome: 'denied',
                reason: `${event.key} kilidi ${Math.round(event.lockedForMs / 1000)} sn (${event.failures} başarısız deneme)`,
              })
              .catch((error: unknown) => logger.error('kilitleme audit kaydı yazılamadı', { error }))
          },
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
      const sequences = new SequenceService({ tx, context })
      const audit = new AuditService({ tx, context, ids })
      container.register(SecurityTokens.Audit, { useValue: audit })
      const cipher = new FieldCipher(parseFieldKeys(config.fieldKeys, config.appKey))
      if (!cipher.configured) logger.warn('alan şifreleme anahtarı yok; sır kasası ve şifreli alanlar kullanılamaz')
      const secrets = new SecretStore({ tx, context, cipher, audit })
      const protection = new ProtectionProvider(secrets, cipher)
      container.register(SecurityTokens.Cipher, { useValue: cipher })
      container.register(SecurityTokens.Secrets, { useValue: secrets })
      container.register(SecurityTokens.ApiTokens, {
        useValue: new ApiTokenStore({ tx, context, ids, audit, permissions }),
      })
      const files = new FileService({
        tx,
        context,
        ids,
        blobs: new LocalBlobStore(fromRoot(config.storageDir)),
        maxBytes: config.uploadMaxMb * 1024 * 1024,
        ...(config.uploadExtensions
          ? {
              extensions: config.uploadExtensions
                .split(',')
                .map((e) => e.trim())
                .filter(Boolean),
            }
          : {}),
      })
      const jobs = new JobQueue({ tx, context, ids, defaultMaxAttempts: config.jobsMaxAttempts })
      container.register(ServicesTokens.Jobs, { useValue: jobs })
      const parameters = new ParameterStore({ tx, context })
      container.register(ServicesTokens.Parameters, { useValue: parameters })
      const backups = new BackupService({
        database: container.resolve(DataTokens.Database),
        tx,
        context,
        logger,
        queue: jobs,
        directory: fromRoot(config.backupDir),
        storageDir: fromRoot(config.storageDir),
        parameters,
        audit,
      })
      container.register(ServicesTokens.Backups, { useValue: backups })
      health.register({ name: 'backup', check: () => backups.health() })
      const extensions = new ExtensionRegistry({ context })
      container.register(ServicesTokens.Extensions, { useValue: extensions })
      const notifications = new NotificationService({ tx, context, ids })
      // Bildirim e-postası (Modül Kitapçığı 02): iş her profilde kayıtlı olmalı (kuyruğa alma da kaydı arar)
      const mailTransport = options.mailTransport ?? createMailTransport(config, logger)
      container.register(ServicesTokens.Mail, {
        useValue: new MailGateway({
          ...(mailTransport ? { transport: mailTransport } : {}),
          reader: new ImapMailboxReader(),
          allowed: (owner) => container.resolve(RuntimeTokens.Modules).registry.get(owner)?.manifest?.capabilities.includes('mail') ?? false,
        }),
      })
      if (mailTransport) {
        const identity = container.resolve(SecurityTokens.IdentityBridge)
        const mailer = new NotificationMailer({
          tx,
          queue: jobs,
          transport: mailTransport,
          logger,
          appUrl: config.appUrl,
          recipient: (userId) => identity.user(userId),
          inLocaleOf: (userId, run) => locales.runFor(userId, run),
        })
        notifications.attachEmail(mailer)
        container.register(ServicesTokens.Mailer, { useValue: mailer })
      }
      container.register(ServicesTokens.Passwords, {
        useValue: new PasswordService({
          tx,
          context,
          queue: jobs,
          credentials: container.resolve(SecurityTokens.Credentials),
          sessions: container.resolve(SecurityTokens.Sessions),
          audit,
          logger,
          user: (userId) => container.resolve(SecurityTokens.IdentityBridge).user(userId),
          ...(mailTransport ? { transport: mailTransport } : {}),
          appUrl: config.appUrl,
        }),
      })
      const cache = new CacheService({ context })
      container.register(ServicesTokens.Notifications, { useValue: notifications })
      const activity = new ActivityService({
        tx,
        context,
        ids,
        files,
        audit,
        notifications,
        resolveMention: async (handle) =>
          (await container.resolve(SecurityTokens.IdentityBridge).findMember(handle, context.requireCompanyId()))?.id,
        resolveName: async (userId) => (await container.resolve(SecurityTokens.IdentityBridge).user(userId))?.name,
      })
      container.register(ServicesTokens.Cache, { useValue: cache })
      container.register(ServicesTokens.SavedViews, { useValue: new SavedViewService({ tx, context, ids }) })
      container.register(ServicesTokens.Tours, { useValue: new TourService({ tx, context }) })
      const preferences = new PreferenceService({ tx, context, locales: () => translations.locales() })
      const locales = new LocaleService({ preferences, context, catalog: translations, defaultLocale: config.defaultLocale })
      container.register(ServicesTokens.Preferences, { useValue: preferences })
      container.register(ServicesTokens.Translations, { useValue: translations })
      container.register(ServicesTokens.Locales, { useValue: locales })
      installTranslator(locales.translator())
      installPreferences(() => context.current()?.display)
      const customFields = new CustomFieldService({ tx, context, ids })
      container.register(ServicesTokens.CustomFields, { useValue: customFields })
      container.register(ServicesTokens.Files, { useValue: files })
      container.register(ServicesTokens.Activity, { useValue: activity })
      container.register(ServicesTokens.UserPhotos, { useValue: new UserPhotoService({ tx, context, files: files.platformAccess('account') }) })
      // Kayda bağlı yazışma: e-posta kapalıyken de kurulur (eski iletiler okunur, bekleyen iş sonuçlanır)
      const correspondence = new CorrespondenceService({
        tx,
        context,
        ids,
        queue: jobs,
        files,
        logger,
        audit,
        ...(mailTransport ? { transport: mailTransport } : {}),
        author: (userId) => container.resolve(SecurityTokens.IdentityBridge).user(userId),
        appUrl: config.appUrl,
      })
      const publicLinks = new PublicLinkService({ tx, context })
      container.register(ServicesTokens.PublicLinks, { useValue: publicLinks })
      container.register(ServicesTokens.Correspondence, { useValue: correspondence })
      container.register(ServicesTokens.Sequences, { useValue: sequences })
      const bus = new MessageBus({
        context,
        tx,
        sequences,
        audit,
        activity,
        files,
        jobs,
        extensions,
        protection,
        parameters,
        notifications,
        pdf: new PdfmakeRenderer(),
        correspondence,
        publicLinks,
        cache,
        customFields,
        ids,
        logger,
        authorizer: container.resolve(SecurityTokens.Authorizer),
        events,
        metrics,
      })
      container.register(MessagingTokens.Events, { useValue: events })
      container.register(MessagingTokens.Bus, { useValue: bus })
      container.register(MessagingTokens.CommandBus, { useValue: bus })
      container.register(MessagingTokens.QueryBus, { useValue: bus })
      container.register(MessagingTokens.Outbox, { useValue: new SqliteOutboxStore({ tx }) })
      const presentation = new PresentationRegistry(translations)
      container.register(RuntimeTokens.Presentation, { useValue: presentation })
      runtime = new ModuleRuntime({
        root: container,
        context,
        tx,
        models: container.resolve(DataTokens.Models),
        bus,
        events,
        permissions,
        presentation,
        sequences,
        jobs,
        extensions,
        parameters,
        customFields,
        protection,
        identity: identityHost(container),
        audit: container.resolve(SecurityTokens.Audit),
        logger,
        roots: config.addonsPath.split(',').map((p) => fromRoot(p.trim())),
        coreVersion: CORE_VERSION,
        sdkVersion: SDK_VERSION,
        requiredModules: (config.requiredModules ?? '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        installStore: new ModuleInstallStore({ tx, context }),
        migrations: new MigrationRunner({ tx, context }),
        backup: (label) => {
          const db = container.resolve(DataTokens.Database)
          const stamp = clock.now().toISOString().replace(/[:.]/g, '-')
          return db.backup(resolve(fromRoot(config.backupDir), `${basename(db.filename, '.db')}-${label}-${stamp}.db`))
        },
        shutdownTimeoutMs: config.shutdownTimeoutMs,
        ...(options.restart ? { restart: options.restart } : {}),
      })
      container.register(RuntimeTokens.Modules, { useValue: runtime })
      health.register({
        name: 'modules',
        critical: true,
        check: () => ({
          status: runtime.health(),
          details: {
            failed: runtime
              .status()
              .filter((s) => s.state === 'FAILED')
              .map((s) => s.id),
          },
        }),
      })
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
        metrics,
        retention: {
          doneMs: config.outboxRetentionDays * DAY_MS,
          inboxMs: config.inboxRetentionDays * DAY_MS,
          intervalMs: config.outboxPurgeIntervalMs,
        },
      })
      container.register(MessagingTokens.Dispatcher, { useValue: dispatcher })
      // PDF 6.4: dead-letter artışı ve teslimat gecikmesi operatöre görünür olmalı
      health.register({
        name: 'outbox',
        check: async () => {
          const summary = await container.resolve(MessagingTokens.Outbox).status(clock.now())
          const lagging = summary.oldestPendingAgeMs !== null && summary.oldestPendingAgeMs > config.outboxLagWarnMs
          return { status: summary.dead > 0 || lagging ? 'degraded' : 'ok', details: { ...summary } }
        },
      })
      if (runsDispatcher) dispatcher.start()
    },
    stop: () => container.resolveOptional(MessagingTokens.Dispatcher)?.stop(),
  })

  // L3 Kuyruk işçisi ve zamanlayıcı (PDF 3.2): dispatcher ile aynı profillerde çalışır.
  kernel.use({
    name: 'jobs',
    start: () => {
      const bus = container.resolve(MessagingTokens.Bus)
      const queue = container.resolve(ServicesTokens.Jobs)
      const worker = new JobWorker({
        queue,
        context,
        ids,
        commands: bus,
        queries: bus,
        logger,
        pollIntervalMs: config.jobsPollMs,
        parameters: container.resolve(ServicesTokens.Parameters),
        notifications: container.resolve(ServicesTokens.Notifications),
        cache: container.resolve(ServicesTokens.Cache),
        mail: container.resolve(ServicesTokens.Mail),
        protection: new ProtectionProvider(
          container.resolve(SecurityTokens.Secrets),
          container.resolve(SecurityTokens.Cipher)
        ),
        retention: { doneMs: config.jobsRetentionDays * DAY_MS, intervalMs: config.outboxPurgeIntervalMs },
      })
      // perCompany zamanlamalar şirket listesini kimlik sağlayıcıdan (base) alır.
      const identity = container.resolve(SecurityTokens.IdentityBridge)
      const scheduler = new Scheduler({
        queue,
        tx: container.resolve(DataTokens.Transactions),
        context,
        ids,
        logger,
        companies: () => identity.companies(),
      })
      container.register(ServicesTokens.JobWorker, { useValue: worker })
      container.register(ServicesTokens.Scheduler, { useValue: scheduler })
      health.register({
        name: 'jobs',
        check: async () => {
          const summary = await queue.status()
          return { status: summary.dead > 0 ? 'degraded' : 'ok', details: { ...summary } }
        },
      })
      if (runsDispatcher) {
        worker.start()
        scheduler.start()
      }
    },
    stop: async () => {
      await container.resolveOptional(ServicesTokens.Scheduler)?.stop()
      await container.resolveOptional(ServicesTokens.JobWorker)?.stop()
    },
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
    health,
    metrics,
    paths: { database: fromRoot(config.dbFile), backups: fromRoot(config.backupDir), storage: fromRoot(config.storageDir) },
  }
}
