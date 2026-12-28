import {
  AuthenticationError,
  AuthorizationError,
  ConflictError,
  InfrastructureError,
  NotFoundError,
  ValidationError,
  isAtlasError,
  type IdGenerator,
  __,
} from '@atlas/kernel'
import type { ExecutionContext, Logger } from '@atlas/core-kernel'
import type { TransactionManager } from '@atlas/core-data'
import type { AuditEntryInput, Authorizer } from '@atlas/core-security'
import type {
  CorrespondenceDraft,
  PrintDocument,
  PublicLinkAccess,
  CommandBus,
  CommandDefinition,
  CommandHandlerRegistration,
  DispatchOptions,
  ExtensionAccess,
  FieldCrypto,
  FileAccess,
  ParameterAccess,
  NotificationAccess,
  CacheAccess,
  CustomFieldAccess,
  SecretAccess,
  JobQueueAccess,
  HandlerAccess,
  HandlerContext,
  HistoryEntry,
  QueryBus,
  QueryDefinition,
  QueryHandlerRegistration,
  SequenceOptions,
} from '@atlas/sdk'
import type { Metrics, Summary } from '@atlas/core-observability'
import type { EventRegistry } from './event-registry.ts'
import { createHash } from 'node:crypto'

interface Entry {
  readonly owner: string
  readonly kind: 'command' | 'query'
  readonly access: HandlerAccess
  readonly requiresCompany: boolean
  validate?(input: unknown): unknown
  handle(input: unknown, ctx: HandlerContext): unknown
}

export interface MessageBusOptions {
  context: ExecutionContext
  tx: TransactionManager
  authorizer: Authorizer
  logger: Logger
  ids: IdGenerator
  /** Yayım denetimi: manifest bildirimi + yayımcı şeması (PDF 6.4). */
  events: EventRegistry
  metrics?: Metrics
  /** Belge numaralandırma servisi (core-services SequenceService). Yoksa ctx.sequences hata verir. */
  sequences?: SequenceProvider
  /** Audit servisi (PDF 3.7 adım 10). Yoksa audit yazılmaz (yalnızca testler). */
  audit?: AuditRecorder
  /** Etkinlik akışı (core-services ActivityService). */
  activity?: ActivityProvider
  /** Dosya deposu (core-services FileService). */
  files?: { accessFor(owner: string): FileAccess }
  /** İş kuyruğu (core-services JobQueue). */
  jobs?: { accessFor(owner: string): JobQueueAccess }
  /** Genişleme noktaları (core-services ExtensionRegistry). */
  extensions?: { accessFor(owner: string, queries: QueryBus): ExtensionAccess }
  /** Sır ve alan şifreleme (core-security ProtectionProvider). */
  protection?: {
    for(owner: string): { secrets: SecretAccess; crypto: FieldCrypto }
    /** Tekrar koruması için saklanan sonuçların şifrelenmesi */
    readonly results?: { seal(value: string, field: string): string; open(value: string, field: string): string }
  }
  /** Tarihli parametreler (core-services ParameterStore). */
  parameters?: { access(): ParameterAccess }
  notifications?: { accessFor(owner: string): NotificationAccess }
  /** PDF üretici (core-services PdfRenderer) */
  pdf?: { render(document: PrintDocument): Promise<Uint8Array> }
  /** Kayda bağlı yazışma (core-services CorrespondenceService) */
  correspondence?: {
    readonly canSend: boolean
    write(resourceType: string, resourceId: string, input: unknown, attachments?: CorrespondenceDraft['attachments']): Promise<string>
  }
  /** Dışarıya açık bağlantılar (core-services PublicLinkService) */
  publicLinks?: PublicLinkAccess
  cache?: { accessFor(owner: string): CacheAccess }
  /** Özel alanlar (core-services CustomFieldService, ADR-0010). */
  customFields?: { access(): CustomFieldAccess }
}

/** Bus'ın etkinlik akışından beklediği yüzey. */
export interface ActivityProvider {
  note(resourceType: string, resourceId: string, body: string): Promise<unknown>
  follow(resourceType: string, resourceId: string, userId: string): Promise<void>
  history(resourceType: string, resourceId: string, limit?: number): Promise<HistoryEntry[]>
  openedByMe(resourceType: string): Promise<string[]>
}

/** Bus'ın audit servisinden beklediği yüzey (core-security AuditService). */
export interface AuditRecorder {
  record(entry: AuditEntryInput): Promise<void>
}

/** Bus'ın numaralandırma servisinden beklediği yüzey. */
export interface SequenceProvider {
  next(code: string, options?: SequenceOptions): Promise<string>
  preview(code: string, options?: SequenceOptions): Promise<string>
}

const notConfigured = (): never => {
  throw new InfrastructureError('Sır ve alan şifreleme yapılandırılmamış.')
}
const unprotected = {
  secrets: { get: notConfigured, set: notConfigured },
  crypto: { encrypt: notConfigured, decrypt: notConfigured, blindIndex: notConfigured },
}

const IDEMPOTENCY_KEY = /^[\x21-\x7e]{1,128}$/

/** Anahtar sırasından bağımsız JSON (tekrar koruması için girdi parmak izi). */
function stableJson(value: unknown): string {
  return (
    JSON.stringify(value, (_k, v: unknown) =>
      v && typeof v === 'object' && !Array.isArray(v)
        ? Object.fromEntries(
            Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          )
        : typeof v === 'bigint'
          ? v.toString()
          : v
    ) ?? 'null'
  )
}

/**
 * Command/Query Bus (PDF 3.7; L3 core/messaging, Bölüm 2.3). Hat:
 * bağlam → principal → company context → doğrulama → yetki → UoW (BEGIN
 * IMMEDIATE) → handler → outbox → COMMIT. Audit (adım 10) Aşama 6'da eklenir.
 */
export class MessageBus implements CommandBus, QueryBus {
  readonly #entries = new Map<string, Entry>()
  readonly #options: MessageBusOptions
  readonly #logger: Logger
  readonly #durations: Summary | undefined

  constructor(options: MessageBusOptions) {
    this.#options = options
    this.#logger = options.logger.child({ component: 'bus' })
    this.#durations = options.metrics?.summary(
      'atlas_bus_handler_duration_ms',
      __('Command/query süreleri (ms; ad, tür ve sonuca göre)')
    )
  }

  registerCommand<I, O>(owner: string, registration: CommandHandlerRegistration<I, O>): void {
    this.#register(
      owner,
      'command',
      registration.command.name,
      registration as CommandHandlerRegistration<unknown, unknown>
    )
  }

  registerQuery<I, O>(owner: string, registration: QueryHandlerRegistration<I, O>): void {
    this.#register(
      owner,
      'query',
      registration.query.name,
      registration as unknown as CommandHandlerRegistration<unknown, unknown>
    )
  }

  removeOwner(owner: string): void {
    for (const [name, entry] of this.#entries) if (entry.owner === owner) this.#entries.delete(name)
  }

  handlers(): Array<{ name: string; owner: string; kind: string; access: HandlerAccess }> {
    return [...this.#entries].map(([name, e]) => ({ name, owner: e.owner, kind: e.kind, access: e.access }))
  }

  dispatch<I, O>(command: CommandDefinition<I, O>, input: I, options?: DispatchOptions): Promise<O> {
    return this.#measured('command', command.name, input, options?.idempotencyKey) as Promise<O>
  }

  ask<I, O>(query: QueryDefinition<I, O>, input: I): Promise<O> {
    return this.#measured('query', query.name, input) as Promise<O>
  }

  /** Sır yazma yalnızca command'dadır; query yan etkisiz kalır. */
  #protection(kind: 'command' | 'query', owner: string): { secrets: SecretAccess; crypto: FieldCrypto } {
    const p = this.#options.protection?.for(owner) ?? unprotected
    if (kind === 'command') return p
    const set = async () => {
      throw new InfrastructureError('Query handler sır yazamaz.')
    }
    return { ...p, secrets: { ...p.secrets, set } }
  }

  /** Query'de yalnızca okuma; servis yoksa okuma boş döner, yazma hata verir. */
  #customFields(kind: 'command' | 'query'): CustomFieldAccess {
    const service = this.#options.customFields?.access()
    const write = (): never => {
      if (kind === 'query') throw new InfrastructureError('Query handler özel alan yazamaz.')
      throw new InfrastructureError('Özel alan servisi yapılandırılmamış.')
    }
    return {
      definitions: (type) => (service ? service.definitions(type) : Promise.resolve([])),
      values: (type, id) => (service ? service.values(type, id) : Promise.resolve({})),
      search: (type, code, value) => (service ? service.search(type, code, value) : Promise.resolve([])),
      set: (type, id, input, options) =>
        service && kind === 'command' ? service.set(type, id, input, options) : write(),
      remove: (type, id) => (service && kind === 'command' ? service.remove(type, id) : write()),
    }
  }

  /** Query'de yalnızca okuma. */
  #files(kind: 'command' | 'query', owner: string): FileAccess {
    const files = (write: boolean): FileAccess => {
      if (write && kind === 'query') throw new InfrastructureError('Query handler dosya yazamaz.')
      const access = this.#options.files?.accessFor(owner)
      if (!access) throw new InfrastructureError('Dosya deposu yapılandırılmamış.')
      return access
    }
    return {
      store: async (input) => files(true).store(input),
      read: async (id) => files(false).read(id),
      thumbnail: async (id) => files(false).thumbnail(id),
      hide: async (id) => files(true).hide(id),
    }
  }

  async #measured(kind: 'command' | 'query', name: string, input: unknown, idempotencyKey?: string): Promise<unknown> {
    if (!this.#durations) return this.#execute(kind, name, input, idempotencyKey)
    const start = performance.now()
    let outcome = 'ok'
    try {
      return await this.#execute(kind, name, input, idempotencyKey)
    } catch (error) {
      outcome = isAtlasError(error) ? error.code : 'INTERNAL_ERROR'
      throw error
    } finally {
      this.#durations.observe(performance.now() - start, { kind, name, outcome })
    }
  }

  #publicLinks(kind: 'command' | 'query', owner: string, type: string): PublicLinkAccess {
    if (kind === 'query') throw new InfrastructureError('Query handler dışarıya açık bağlantı veremez.')
    if (!type.startsWith(`${owner}.`)) throw new InfrastructureError(`"${owner}" modülü "${type}" kaydına bağlantı veremez.`)
    if (!this.#options.publicLinks) throw new InfrastructureError('Dışarıya açık bağlantı servisi yapılandırılmamış.')
    return this.#options.publicLinks
  }

  #register(
    owner: string,
    kind: 'command' | 'query',
    name: string,
    registration: CommandHandlerRegistration<unknown, unknown>
  ): void {
    const access = registration.access as HandlerAccess | undefined
    const valid =
      access !== undefined &&
      (('public' in access && access.public === true) ||
        ('permission' in access && typeof access.permission === 'string' && access.permission.length > 0))
    if (!valid) {
      // deny-by-default: izin bildirmeyen handler kayıt aşamasında reddedilir
      throw new ValidationError(__('{kind} "{name}" bir permission bildirmeli veya açıkça public olmalı.', { kind, name }))
    }
    if (!name.startsWith(`${owner}.`)) {
      throw new ValidationError(__('{kind} adı modül önekiyle başlamalı: "{name}" ({owner})', { kind, name, owner }))
    }
    const existing = this.#entries.get(name)
    if (existing) throw new ConflictError(__('{kind} "{name}" zaten "{owner}" tarafından kayıtlı.', { kind, name, owner: existing.owner }))
    this.#entries.set(name, {
      owner,
      kind,
      access,
      requiresCompany: registration.requiresCompany ?? true,
      ...(registration.validate ? { validate: registration.validate.bind(registration) } : {}),
      handle: registration.handle.bind(registration) as Entry['handle'],
    })
  }

  async #execute(kind: 'command' | 'query', name: string, input: unknown, idempotencyKey?: string): Promise<unknown> {
    const { context, tx, authorizer } = this.#options
    if (idempotencyKey !== undefined && !IDEMPOTENCY_KEY.test(idempotencyKey)) {
      throw new ValidationError(__('Tekrar koruması anahtarı 1-128 yazdırılabilir ASCII karakter olmalı.'))
    }
    const entry = this.#entries.get(name)
    if (!entry || entry.kind !== kind) throw new NotFoundError(__('{kind} "{name}" için handler yok.', { kind, name }))
    const state = context.current()
    if (!state) throw new InfrastructureError(`${kind} "${name}" Execution Context dışında çağrılamaz.`)

    // 2) Kimlik
    const isPublic = 'public' in entry.access
    if (!isPublic && !state.principal) throw new AuthenticationError(__('Kimlik doğrulaması gerekli.'))
    // 3) Company Context (bağlama doğrulanmış olarak HTTP/worker katmanında yazılır)
    if (entry.requiresCompany) context.requireCompanyId()
    // 4) Doğrulama — transaction açılmadan
    let validated = input
    if (entry.validate) {
      try {
        validated = entry.validate(input)
      } catch (error) {
        throw isAtlasError(error) ? error : new ValidationError((error as Error).message, [], { cause: error })
      }
    }
    // 5) Yetki
    if ('permission' in entry.access) {
      const allowed = await authorizer.can(state.principal!, entry.access.permission, state.companyId)
      if (!allowed) {
        this.#logger.warn('yetki reddedildi', { audit: 'denied', handler: name, permission: entry.access.permission })
        await this.#audit({ action: name, outcome: 'denied', reason: entry.access.permission })
        throw new AuthorizationError(__('Bu işlem için yetkiniz yok ({permission}).', { permission: entry.access.permission }))
      }
    }

    const sequences = this.#options.sequences
    const noSequences = (): never => {
      throw new InfrastructureError('Numaralandırma servisi yapılandırılmamış.')
    }
    let annotation: Pick<AuditEntryInput, 'resourceType' | 'resourceId' | 'changes'> = {}
    const makeContext = (publish: HandlerContext['publish']): HandlerContext => ({
      correlationId: state.correlationId,
      principal: state.principal,
      companyId: state.companyId,
      now: () => context.now(),
      newId: () => this.#options.ids.next(),
      publish,
      sequences: {
        next:
          kind === 'command' && sequences
            ? (code, opts) => sequences.next(code, opts)
            : kind === 'query'
              ? () => {
                  throw new InfrastructureError('Query handler belge numarası alamaz; preview kullanın.')
                }
              : noSequences,
        preview: sequences ? (code, opts) => sequences.preview(code, opts) : noSequences,
      },
      activity: {
        note: async (type, id, body) => {
          if (kind === 'query') throw new InfrastructureError('Query handler etkinlik yazamaz.')
          if (!this.#options.activity) throw new InfrastructureError('Etkinlik akışı yapılandırılmamış.')
          await this.#options.activity.note(type, id, body)
        },
        follow: async (type, id, userId) => {
          if (kind === 'query') throw new InfrastructureError('Query handler etkinlik yazamaz.')
          if (!this.#options.activity) throw new InfrastructureError('Etkinlik akışı yapılandırılmamış.')
          await this.#options.activity.follow(type, id, userId)
        },
        history: async (type, id, limit) => {
          if (!type.startsWith(`${entry.owner}.`))
            throw new InfrastructureError(`"${entry.owner}" modülü "${type}" kaydının geçmişini okuyamaz.`)
          if (!this.#options.activity) throw new InfrastructureError('Etkinlik akışı yapılandırılmamış.')
          return this.#options.activity.history(type, id, limit)
        },
        openedByMe: async (type) => {
          if (!type.startsWith(`${entry.owner}.`))
            throw new InfrastructureError(`"${entry.owner}" modülü "${type}" kayıtlarını sorgulayamaz.`)
          if (!this.#options.activity) throw new InfrastructureError('Etkinlik akışı yapılandırılmamış.')
          return this.#options.activity.openedByMe(type)
        },
      },
      extensions: this.#options.extensions
        ? this.#options.extensions.accessFor(entry.owner, this)
        : {
            check: async () => ({ allow: true }),
            require: async () => {},
            provide: async () => undefined,
            collect: async () => [],
          },
      ...this.#protection(kind, entry.owner),
      parameters: this.#options.parameters?.access() ?? { get: notConfigured, require: notConfigured },
      notifications: {
        notify: async (userIds, n) => {
          if (kind === 'query') throw new InfrastructureError('Query handler bildirim gönderemez.')
          if (!this.#options.notifications) throw new InfrastructureError('Bildirim servisi yapılandırılmamış.')
          return this.#options.notifications.accessFor(entry.owner).notify(userIds, n)
        },
      },
      documents: {
        pdf: async (document) => {
          if (!this.#options.pdf) throw new InfrastructureError('PDF üretici yapılandırılmamış.')
          return this.#options.pdf.render(document)
        },
      },
      correspondence: {
        canSend: this.#options.correspondence?.canSend ?? false,
        send: async (type, id, { attachments, ...draft }) => {
          if (kind === 'query') throw new InfrastructureError('Query handler e-posta yazamaz.')
          if (!type.startsWith(`${entry.owner}.`))
            throw new InfrastructureError(`"${entry.owner}" modülü "${type}" kaydından e-posta yazamaz.`)
          if (!this.#options.correspondence) throw new InfrastructureError('Yazışma servisi yapılandırılmamış.')
          return this.#options.correspondence.write(type, id, draft, attachments)
        },
      },
      publicLinks: {
        issue: async (type, id) => this.#publicLinks(kind, entry.owner, type).issue(type, id),
        revoke: async (type, id) => this.#publicLinks(kind, entry.owner, type).revoke(type, id),
      },
      cache: this.#options.cache?.accessFor(entry.owner) ?? {
        get: () => undefined,
        set: () => {},
        delete: () => {},
        getOrSet: (_k, _t, load) => load(),
      },
      customFields: this.#customFields(kind),
      files: this.#files(kind, entry.owner),
      jobs: {
        enqueue: async (job, payload, opts) => {
          if (kind === 'query') throw new InfrastructureError('Query handler iş kuyruğa alamaz.')
          if (!this.#options.jobs) throw new InfrastructureError('İş kuyruğu yapılandırılmamış.')
          await this.#options.jobs.accessFor(entry.owner).enqueue(job, payload, opts)
        },
      },
      afterCommit: (fn) => {
        if (kind === 'query') throw new InfrastructureError('Query handler commit kancası ekleyemez.')
        tx.requireWritable().afterCommit(fn)
      },
      can: async (permission) =>
        state.principal ? Boolean(await authorizer.can(state.principal, permission, state.companyId)) : false,
      audit: {
        resource: (resourceType, resourceId, changes) => {
          annotation = { resourceType, resourceId, ...(changes ? { changes } : {}) }
        },
      },
    })

    if (kind === 'query') {
      return entry.handle(
        validated,
        makeContext(() => {
          throw new InfrastructureError('Query handler olay yayımlayamaz.')
        })
      )
    }

    // 6-9) UoW: BEGIN IMMEDIATE → (tekrar koruması) → handler → outbox → COMMIT (hata → ROLLBACK)
    let replayed = false
    try {
      return await tx.transaction(async (uow) => {
        const companyKey = state.companyId ?? ''
        const hash =
          idempotencyKey === undefined ? '' : createHash('sha256').update(stableJson(validated)).digest('hex')
        const results = this.#options.protection?.results
        const resultField = `${name}:${companyKey}:${idempotencyKey ?? ''}`
        if (idempotencyKey !== undefined) {
          const prior = await uow.connection.get<{ request_hash: string; result: string }>(
            'SELECT request_hash, result FROM core_idempotency WHERE command = ? AND company_id = ? AND key = ?',
            [name, companyKey, idempotencyKey]
          )
          if (prior) {
            if (prior.request_hash !== hash) {
              throw new ConflictError(__('Bu tekrar koruması anahtarı "{name}" için farklı bir girdiyle kullanılmış.', { name }))
            }
            this.#logger.info('tekrar eden command atlandı', { handler: name })
            replayed = true
            return JSON.parse(results?.open(prior.result, resultField) ?? prior.result) as unknown
          }
        }
        const result = await entry.handle(
          validated,
          makeContext((event, payload, options) => {
            const validated = this.#options.events.preparePublish(entry.owner, event, payload)
            uow.recordEvent({
              name: event.name,
              payload: validated,
              ...(options?.aggregateId ? { aggregateId: options.aggregateId } : {}),
            })
          })
        )
        // 10) Audit: aynı transaction'da; yazılamazsa command da geri alınır
        await this.#options.audit?.record({ action: name, outcome: 'success', ...annotation })
        if (idempotencyKey !== undefined) {
          const json = stableJson(result ?? null)
          await uow.connection.run(
            'INSERT INTO core_idempotency (command, company_id, key, request_hash, result, created_at) VALUES (?, ?, ?, ?, ?, ?)',
            [name, companyKey, idempotencyKey, hash, results?.seal(json, resultField) ?? json, context.now().toISOString()]
          )
        }
        return result
      })
    } catch (error) {
      if (!replayed) {
        const reason = isAtlasError(error) ? `${error.code}: ${error.message}` : 'INTERNAL_ERROR'
        await this.#audit({ action: name, outcome: 'failed', reason, ...annotation })
      }
      throw error
    }
  }

  /** Command dışı audit (ret, başarısızlık); yazılamazsa asıl hatayı gizlemez, loglar. */
  async #audit(entry: AuditEntryInput): Promise<void> {
    if (!this.#options.audit) return
    try {
      await this.#options.audit.record(entry)
    } catch (error) {
      this.#logger.error('audit yazılamadı', {
        action: entry.action,
        outcome: entry.outcome,
        error: (error as Error).message,
      })
    }
  }
}
