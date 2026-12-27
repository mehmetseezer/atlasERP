import { ValidationError, type Token, __ } from '@atlas/kernel'
import type { Container, ExecutionContext, Logger } from '@atlas/core-kernel'
import { TableGateway, type ScopedModelAdapter, type SealedColumns, type TransactionManager } from '@atlas/core-data'
import type { AuditService, PermissionRegistry, ProtectionProvider } from '@atlas/core-security'
import type {
  BootContext,
  DecisionPoint,
  PanelContribution,
  PanelSlot,
  ProviderPoint,
  JobRegistration,
  ModuleManifest,
  RegisterContext,
  ScopedTable,
  TableOptions,
  ServiceResolver,
  ShutdownContext,
  LucidModel,
  TableRow,
  CredentialAccess,
  IdentityProvider,
  AdministrationAccess,
  AdminModule,
  ModuleCapability,
} from '@atlas/sdk'
import type { EventRegistry, MessageBus } from '@atlas/core-messaging'
import type {
  CustomFieldService,
  ExtensionRegistry,
  JobQueue,
  ParameterStore,
  SequenceService,
} from '@atlas/core-services'
import type { PresentationRegistry } from './presentation.ts'

export interface ModuleContextDeps {
  readonly root: Container
  readonly context: ExecutionContext
  readonly tx: TransactionManager
  /** Lucid modellerini modül kapsamına bağlar (ADR-0001). */
  readonly models: ScopedModelAdapter
  readonly bus: MessageBus
  readonly events: EventRegistry
  readonly permissions: PermissionRegistry
  readonly presentation: PresentationRegistry
  /** Belge numara serileri (core_sequences). */
  readonly sequences: SequenceService
  /** Arka plan işleri ve zamanlamalar. */
  readonly jobs: JobQueue
  readonly extensions: ExtensionRegistry
  readonly parameters: ParameterStore
  /** Özel alanlar (ADR-0010). Verilmezse hedef bildirimi yok sayılır (yalnızca testler). */
  readonly customFields?: CustomFieldService
  /** Kimlik sağlayıcı bağlantısı (core-security IdentityBridge + CredentialStore). */
  readonly identity?: IdentityHost
  /** Yönetim portu için denetim kaydı (verilmezse arama boş döner). */
  readonly audit?: AuditService
  /** Yönetim portu için modül listesi (ModuleRuntime doldurur). */
  readonly modulesInfo?: () => Promise<AdminModule[]>
  /** Modül aç/kapat (ModuleRuntime doldurur). */
  readonly setModuleEnabled?: (id: string, enabled: boolean) => Promise<string[]>
  readonly startedAt?: string
  /** Süreci yeniden başlatır; gözetmen yoksa verilmez. */
  readonly restart?: () => void
  /** Şifreli tablo kolonları (PDF 8.9); verilmezse şifreli kolon bildiren modül kaydolamaz. */
  readonly protection?: ProtectionProvider
  /** Modülün şifreli tabloları; açılışta yeniden şifrelenir. */
  readonly sealedTables?: Array<{ reseal(): Promise<number> }>
  readonly logger: Logger
}

export interface IdentityHost {
  provide(owner: string, provider: IdentityProvider): CredentialAccess
  removeOwner(owner: string): void
}

/**
 * Bir modül için RegisterContext üretir (PDF 3.10). Her kayıt modülün kendi
 * namespace'iyle yapılır ve manifest ile tutarlılığı denetlenir; geri alma
 * `rollbackModule` ile sahip bazında yapılır.
 */
export function createRegisterContext(
  manifest: ModuleManifest,
  scope: Container,
  deps: ModuleContextDeps,
  moduleDir?: string
): RegisterContext {
  const owner = manifest.id
  deps.presentation.registerViews(manifest, moduleDir)
  deps.presentation.registerIcon(manifest, moduleDir)
  deps.presentation.registerTours(manifest, moduleDir)
  deps.presentation.registerTranslations(manifest, moduleDir)
  const declaredPermissions = new Set(manifest.permissions)
  const assertPermission = (permission: string, where: string) => {
    if (!declaredPermissions.has(permission)) {
      throw new ValidationError(__('{owner}: {where} manifest’te bildirilmemiş bir izin kullanıyor: {permission}', { owner, where, permission }))
    }
  }
  /** PDF 5.1: modül yalnızca manifestte bildirdiği kabiliyetin kaydını yapabilir. */
  const assertCapability = (capability: ModuleCapability, what: string) => {
    if (!manifest.capabilities.includes(capability)) {
      throw new ValidationError(__('{owner}: {what} için manifest’te "{capability}" kabiliyeti bildirilmeli.', { owner, what, capability }))
    }
  }
  const tables = new Map(manifest.data.tables.map((t) => [t.name, t]))
  const gateways = new Map<string, TableGateway>()

  return {
    manifest,
    logger: deps.logger.child({ module: owner }),
    services: {
      register<T>(token: Token<T>, factory: (services: ServiceResolver) => T) {
        scope.register(token, { useFactory: () => factory(scope) }, owner)
      },
      expose<T>(token: Token<T>, factory: (services: ServiceResolver) => T) {
        // Public servis kökte yayımlanır ama modül scope'unda çözülür.
        deps.root.register(token, { useFactory: () => factory(scope) }, owner)
      },
    },
    commands: {
      register(registration) {
        if (registration.access && 'permission' in registration.access)
          assertPermission(registration.access.permission, registration.command.name)
        deps.bus.registerCommand(owner, registration)
      },
    },
    queries: {
      register(registration) {
        if (registration.access && 'permission' in registration.access)
          assertPermission(registration.access.permission, registration.query.name)
        deps.bus.registerQuery(owner, registration)
      },
    },
    permissions: {
      define(permission, options = {}) {
        assertPermission(permission, 'permissions.define')
        deps.permissions.define({ name: permission, owner, ...options })
      },
      list() {
        return deps.permissions.list().map((p) => ({
          name: p.name,
          owner: p.owner,
          ...(p.label ? { label: p.label } : {}),
        }))
      },
    },
    data: {
      model<M extends LucidModel>(Model: M): M {
        const declaration = tables.get(Model.table)
        if (!declaration) {
          throw new ValidationError(
            __('{owner}: {name} modelinin tablosu "{table}" manifest data.tables içinde bildirilmemiş.', { owner, name: Model.name, table: Model.table })
          )
        }
        return deps.models.bind(Model, declaration.scope)
      },
      table<R extends TableRow>(name: string, options?: TableOptions<R>): ScopedTable<R> {
        const declaration = tables.get(name)
        if (!declaration) {
          throw new ValidationError(__('{owner}: "{name}" tablosu manifest data.tables içinde bildirilmemiş.', { owner, name }))
        }
        let gateway = gateways.get(name)
        const columns = options?.sealed as SealedColumns | undefined
        if (gateway && columns) throw new ValidationError(__('{owner}: "{name}" şifreli kolonları tablonun ilk kullanımında bildirilmeli.', { owner, name }))
        if (columns && !deps.protection) throw new ValidationError(__('{owner}: şifreli kolon için alan şifrelemesi yapılandırılmamış.', { owner }))
        if (!gateway) {
          gateway = new TableGateway({
            table: name,
            scope: declaration.scope,
            tx: deps.tx,
            context: deps.context,
            ...(columns ? { sealed: { columns, seal: deps.protection!.columns(owner) } } : {}),
          })
          gateways.set(name, gateway)
          if (columns) deps.sealedTables?.push(gateway)
        }
        return gateway as unknown as ScopedTable<R>
      },
    },
    http: deps.presentation.httpFor(manifest),
    navigation: deps.presentation.navigationFor(manifest),
    widgets: deps.presentation.widgetsFor(manifest),
    sequences: {
      define(definition) {
        deps.sequences.define(owner, definition)
      },
    },
    extensions: {
      declare(point) {
        assertCapability('extensions', __('genişleme noktası'))
        deps.extensions.declare(owner, point)
      },
      decide(point, handler, options) {
        assertCapability('extensions', __('genişleme katkısı'))
        deps.extensions.contribute(owner, point as DecisionPoint<unknown>, handler as never, options)
      },
      provide(point, handler, options) {
        assertCapability('extensions', __('genişleme katkısı'))
        deps.extensions.contribute(owner, point as ProviderPoint<unknown, unknown>, handler as never, options)
      },
      panel(slot, contribution) {
        assertCapability('extensions', __('panel katkısı'))
        deps.extensions.panel(owner, slot as PanelSlot<unknown>, contribution as PanelContribution<unknown>)
      },
    },
    parameters: {
      define(definition) {
        deps.parameters.define(owner, definition)
      },
    },
    customFields: {
      target(target) {
        deps.customFields?.declareTarget(owner, target)
      },
    },
    jobs: {
      register(registration) {
        assertCapability('jobs', __('arka plan işi'))
        deps.jobs.register(owner, registration as JobRegistration<unknown>)
      },
      schedule(registration) {
        assertCapability('jobs', __('zamanlanmış iş'))
        deps.jobs.schedule(owner, registration)
      },
    },
    identity: {
      provide(provider) {
        assertCapability('identity', __('kimlik sağlayıcı'))
        if (!deps.identity) throw new ValidationError(__('{owner}: kimlik bağlantısı yapılandırılmamış.', { owner }))
        return deps.identity.provide(owner, provider)
      },
    },
    administration: {
      access() {
        assertCapability('administration', __('yönetim portu'))
        if (manifest.trust !== 'core')
          throw new ValidationError(__('{owner}: yönetim portu yalnızca core güvenli modüle açıktır.', { owner }))
        return administrationAccess(deps)
      },
    },
    events: {
      publish: {
        register(registration) {
          assertCapability('events', __('olay kaydı'))
          deps.events.registerPublisher(owner, registration)
        },
      },
      subscribe: {
        register(registration) {
          assertCapability('events', __('olay kaydı'))
          deps.events.registerSubscriber(owner, registration)
        },
      },
    },
  }
}

export function createBootContext(
  manifest: ModuleManifest,
  scope: Container,
  deps: ModuleContextDeps,
  isModuleAvailable: (id: string) => boolean
): BootContext {
  return {
    manifest,
    logger: deps.logger.child({ module: manifest.id }),
    services: scope,
    commands: deps.bus,
    queries: deps.bus,
    isModuleAvailable,
  }
}

export function createShutdownContext(manifest: ModuleManifest, deps: ModuleContextDeps): ShutdownContext {
  return { manifest, logger: deps.logger.child({ module: manifest.id }) }
}

/** Bir modülün tüm kayıtlarını geri alır (PDF 5.3: REGISTERED başarısızsa kayıtlar geri alınır). */
export function rollbackModule(owner: string, deps: ModuleContextDeps): void {
  deps.root.unregisterOwner(owner)
  deps.bus.removeOwner(owner)
  deps.events.removeOwner(owner)
  deps.permissions.removeOwner(owner)
  deps.presentation.removeOwner(owner)
  deps.sequences.removeOwner(owner)
  deps.jobs.removeOwner(owner)
  deps.extensions.removeOwner(owner)
  deps.parameters.removeOwner(owner)
  deps.customFields?.removeOwner(owner)
  deps.identity?.removeOwner(owner)
}

function administrationAccess(deps: ModuleContextDeps): AdministrationAccess {
  return {
    sequences: {
      list: (companyId) => deps.sequences.list(companyId),
      setTemplate: (companyId, code, pattern, reset) => deps.sequences.setTemplate(companyId, code, pattern, reset),
    },
    modules: {
      list: () => (deps.modulesInfo ? deps.modulesInfo() : Promise.resolve([])),
      setEnabled(id, enabled) {
        if (!deps.setModuleEnabled) throw new ValidationError(__('Modül yönetimi yapılandırılmamış.'))
        return deps.setModuleEnabled(id, enabled)
      },
      startedAt: deps.startedAt ?? '',
      ...(deps.restart ? { restart: deps.restart } : {}),
    },
    customFields: {
      targets: () => deps.customFields?.targets() ?? [],
      list: (companyId, resourceType) =>
        deps.customFields ? deps.customFields.list(companyId, resourceType) : Promise.resolve([]),
      get: (companyId, id) => requireCustomFields(deps).get(companyId, id),
      save: (companyId, input) => requireCustomFields(deps).save(companyId, input),
      usage: (companyId, id) => (deps.customFields ? deps.customFields.usage(companyId, id) : Promise.resolve(0)),
    },
    audit: {
      async search(filter) {
        if (!deps.audit) return { entries: [], hasMore: false }
        const { entries, hasMore } = await deps.audit.search(filter)
        return {
          entries: entries.map(({ userAgent: _ua, ...e }) => e),
          hasMore,
        }
      },
    },
  }
}

function requireCustomFields(deps: ModuleContextDeps): CustomFieldService {
  if (!deps.customFields) throw new ValidationError(__('Özel alan servisi yapılandırılmamış.'))
  return deps.customFields
}
