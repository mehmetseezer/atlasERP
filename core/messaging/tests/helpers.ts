import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { userPrincipal, type Principal } from '@atlas/kernel'
import { ExecutionContext, FixedClock, Logger, UlidGenerator } from '@atlas/core-kernel'
import { SqliteDatabaseManager, TransactionManager, ensureCoreSchema } from '@atlas/core-data'
import { AuditService, PrincipalPermissionAuthorizer } from '@atlas/core-security'
import {
  EventRegistry,
  MessageBus,
  OutboxDispatcher,
  SqliteOutboxStore,
  type MessageBusOptions,
  type OutboxDispatcherOptions,
} from '../src/index.ts'

export interface MessagingFixtureOptions {
  publishes?: Record<string, string[]>
  subscribes?: Record<string, string[]>
  dispatcher?: Partial<OutboxDispatcherOptions>
  sequences?: MessageBusOptions['sequences']
  audit?: boolean
  protection?: NonNullable<ConstructorParameters<typeof MessageBus>[0]['protection']>
}

/** Gerçek SQLite (geçici dosya) üzerinde bus + outbox + dispatcher. */
export async function createMessagingFixture(options: MessagingFixtureOptions = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-messaging-'))
  const db = new SqliteDatabaseManager({ filename: join(dir, 'atlas.db') })
  await db.open()
  await ensureCoreSchema(db, () => new Date())
  const clock = new FixedClock('2026-06-01T10:00:00.000Z')
  const ids = new UlidGenerator(clock)
  const context = new ExecutionContext({ clock, ids })
  const logs: Array<Record<string, unknown>> = []
  const logger = new Logger({ level: 'debug', context, sink: (line) => void logs.push(JSON.parse(line) as Record<string, unknown>) })
  const tx = new TransactionManager({ database: db, context, ids })
  const publishes = options.publishes ?? {}
  const subscribes = options.subscribes ?? {}
  const events = new EventRegistry({
    canPublish: (owner, name) => publishes[owner]?.includes(name) ?? false,
    canSubscribe: (owner, name) => subscribes[owner]?.includes(name) ?? false,
  })
  const audit = options.audit ? new AuditService({ tx, context, ids }) : undefined
  const bus = new MessageBus({
    context,
    tx,
    ids,
    logger,
    authorizer: new PrincipalPermissionAuthorizer(),
    events,
    ...(options.sequences ? { sequences: options.sequences } : {}),
    ...(audit ? { audit } : {}),
    ...(options.protection ? { protection: options.protection } : {}),
  })
  const store = new SqliteOutboxStore({ tx })
  const dispatcher = new OutboxDispatcher({
    store,
    events,
    tx,
    context,
    commands: bus,
    queries: bus,
    ids,
    logger,
    maxAttempts: 3,
    backoffBaseMs: 1000,
    ...options.dispatcher,
  })

  const as = <T>(principal: Principal, companyId: string, fn: () => Promise<T>) =>
    context.run({ principal, companyId, correlationId: 'corr-1' }, fn)

  const outbox = () =>
    db
      .reader()
      .all<Record<string, unknown>>(
        'SELECT id, event_name, event_type, event_version, status, attempts, aggregate_id, seq, company_id, actor_id, correlation_id, causation_id, available_at, last_error FROM core_outbox ORDER BY occurred_at, id'
      )

  const inbox = () =>
    db.reader().all<{ consumer: string; event_id: string }>('SELECT consumer, event_id FROM core_inbox ORDER BY processed_at, consumer')

  return {
    db,
    clock,
    ids,
    context,
    logger,
    logs,
    tx,
    events,
    bus,
    audit,
    store,
    dispatcher,
    as,
    outbox,
    inbox,
    editor: userPrincipal('u-editor', { permissions: ['sales.order.confirm', 'stock.reservation.create'] }),
    cleanup: async () => {
      await dispatcher.stop()
      await db.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}
