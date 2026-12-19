import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { userPrincipal } from '@atlas/kernel'
import { ExecutionContext, FixedClock, Logger, UlidGenerator } from '@atlas/core-kernel'
import { SqliteDatabaseManager, TransactionManager, ensureCoreSchema } from '@atlas/core-data'
import {
  JobQueue,
  JobWorker,
  MemoryMailTransport,
  NotificationMailer,
  NotificationService,
  RealtimeRelay,
  maskAddress,
  type RealtimePayload,
} from '../src/index.ts'

let dir: string
let db: SqliteDatabaseManager
let context: ExecutionContext
let clock: FixedClock
let ids: UlidGenerator
let tx: TransactionManager
let queue: JobQueue
let notifications: NotificationService
let transport: MemoryMailTransport
let mailer: NotificationMailer
const logger = new Logger({ level: 'fatal', sink: () => {} })

const people: Record<string, { email: string; name: string; isActive: boolean }> = {
  'u-b': { email: 'bora@ornek.com', name: 'Bora', isActive: true },
  'u-c': { email: 'cem@ornek.com', name: 'Cem', isActive: false },
  'u-d': { email: 'deniz@ornek.com', name: 'Deniz <Yönetici>', isActive: true },
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'atlas-mail-'))
  db = new SqliteDatabaseManager({ filename: join(dir, 'atlas.db') })
  await db.open()
  await ensureCoreSchema(db, () => new Date())
  clock = new FixedClock('2026-06-01T10:00:00.000Z')
  ids = new UlidGenerator(clock)
  context = new ExecutionContext({ clock, ids })
  tx = new TransactionManager({ database: db, context, ids })
  queue = new JobQueue({ tx, context, ids })
  transport = new MemoryMailTransport()
  mailer = new NotificationMailer({
    tx,
    queue,
    transport,
    logger,
    appUrl: 'https://erp.ornek.com',
    recipient: (id) => Promise.resolve(people[id]),
  })
  notifications = new NotificationService({ tx, context, ids, email: mailer })
})

afterEach(async () => {
  await db.close()
  rmSync(dir, { recursive: true, force: true })
})

const as = <T>(userId: string, companyId: string, fn: () => Promise<T>) =>
  context.run({ principal: userPrincipal(userId, { permissions: [] }), companyId, correlationId: 'c' }, fn)

const worker = () => new JobWorker({ queue, context, ids, logger, commands: {} as never, queries: {} as never })

describe('NotificationMailer', () => {
  it('e-postayı kuyruktan gönderir; kapatılmış tercih, pasif kullanıcı ve okunmuş bildirim atlanır', async () => {
    await notifications.setPreference('u-d', 'base.approval-requested', 'email', false)
    await as('u-a', 'c1', () =>
      notifications.notify(['u-b', 'u-c', 'u-d'], {
        kind: 'base.approval-requested',
        title: 'Onay bekliyor',
        body: 'SO-1',
        link: '/sales/orders/1',
      })
    )
    expect(transport.sent).toHaveLength(0) // commit edildi ama gönderim kuyrukta
    const run = await worker().drain()
    expect(run.done).toBe(2) // u-b ve u-c için iş; u-d e-postayı kapattı
    expect(transport.sent).toHaveLength(1)
    expect(transport.sent[0]).toMatchObject({ to: 'bora@ornek.com', subject: '[Atlas] Onay bekliyor' })
    expect(transport.sent[0]!.text).toContain('https://erp.ornek.com/sales/orders/1')
  })

  it('zorunlu bildirim e-posta tercihine rağmen gider; HTML kaçışlanır', async () => {
    await notifications.setPreference('u-d', 'base.approval-requested', 'email', false)
    await as('u-a', 'c1', () =>
      notifications.notify(['u-d'], { kind: 'base.approval-requested', title: '<b>Onay</b>', mandatory: true })
    )
    await worker().drain()
    expect(transport.sent).toHaveLength(1)
    expect(transport.sent[0]!.html).toContain('&lt;b&gt;Onay&lt;/b&gt;')
    expect(transport.sent[0]!.html).toContain('Deniz &lt;Yönetici&gt;')
  })

  it('kullanıcı uygulamada okuduysa e-posta gitmez; başka şirketin bildirimi okunamaz', async () => {
    await as('u-a', 'c1', () => notifications.notify(['u-b'], { kind: 'sales.order-confirmed', title: 'Onaylandı' }))
    const [n] = await as('u-b', 'c1', () => notifications.list('u-b'))
    expect(await mailer.send(n!.id, 'c2')).toBe('skipped')
    await as('u-b', 'c1', () => notifications.markRead('u-b'))
    await worker().drain()
    expect(transport.sent).toHaveLength(0)
  })

  it('adres logda maskelenir', () => {
    expect(maskAddress('bora@ornek.com')).toBe('b***@ornek.com')
    expect(maskAddress('bozuk')).toBe('***')
  })
})

describe('NotificationService · açma ve tercihler', () => {
  it('open yalnızca kendi bildirimini okundu yapar', async () => {
    await as('u-a', 'c1', () =>
      notifications.notify(['u-b'], { kind: 'sales.order-confirmed', title: 'Onaylandı', link: '/x' })
    )
    const [n] = await as('u-b', 'c1', () => notifications.list('u-b'))
    expect(await as('u-d', 'c1', () => notifications.open('u-d', n!.id))).toBeUndefined()
    expect(await as('u-b', 'c2', () => notifications.open('u-b', n!.id))).toBeUndefined()
    expect(await as('u-b', 'c1', () => notifications.open('u-b', n!.id))).toEqual({ link: '/x' })
    expect(await as('u-b', 'c1', () => notifications.unreadCount('u-b'))).toBe(0)
    await notifications.setPreference('u-b', 'sales.order-confirmed', 'email', false)
    expect(await notifications.preferences('u-b')).toEqual({
      kinds: ['sales.order-confirmed'],
      disabled: [{ kind: 'sales.order-confirmed', channel: 'email' }],
    })
  })
})

describe('RealtimeRelay', () => {
  const setup = (events: string[] = []) => {
    const sent: Array<{ channel: string; payload: RealtimePayload }> = []
    const relay = new RealtimeRelay({
      tx,
      logger,
      now: () => clock.now(),
      broadcaster: { broadcast: (channel, payload) => sent.push({ channel, payload }) },
      realtimeEvents: () => new Set(events),
    })
    return { relay, sent }
  }

  it('commit edilmiş bildirimi kullanıcının şirket kanalına bir kez yayımlar; geçmişi yeniden yaymaz', async () => {
    await as('u-a', 'c1', () => notifications.notify(['u-b'], { kind: 'sales.order-confirmed', title: 'Eski' }))
    clock.advance(10_000)
    const { relay, sent } = setup()
    await relay.runOnce() // imleç şimdi; 10 sn önceki bildirim yayımlanmaz
    expect(sent).toHaveLength(0)
    await as('u-a', 'c1', () =>
      notifications.notify(['u-b', 'u-d'], { kind: 'sales.order-confirmed', title: 'Yeni', link: '/s/1' })
    )
    expect(await relay.runOnce()).toBe(2)
    expect(await relay.runOnce()).toBe(0) // tekrar yok
    expect(sent.map((s) => s.channel)).toEqual([
      'company/c1/users/u-b/notifications',
      'company/c1/users/u-d/notifications',
    ])
    expect(sent[0]!.payload).toMatchObject({ type: 'notification', title: 'Yeni', link: '/s/1' })
  })

  it('geç görünen (erken damgalı) satırı örtüşme penceresiyle yakalar', async () => {
    const { relay, sent } = setup()
    await relay.runOnce()
    clock.advance(2000)
    await as('u-a', 'c1', () => notifications.notify(['u-b'], { kind: 'sales.x', title: 'A' }))
    await relay.runOnce()
    // aynı damgayla (imleçten önce) ikinci bildirim
    clock.advance(-1000)
    await as('u-a', 'c1', () => notifications.notify(['u-d'], { kind: 'sales.x', title: 'B' }))
    await relay.runOnce()
    expect(sent.map((s) => s.payload.title)).toEqual(['A', 'B'])
  })

  it('yalnızca realtime işaretli olayları modül kanalına, veri taşımadan yayımlar', async () => {
    const { relay, sent } = setup(['sales.order-confirmed.v1'])
    await relay.runOnce()
    clock.advance(1000)
    const now = clock.now().toISOString()
    await tx.transaction(async (uow) => {
      for (const [id, name, agg] of [
        ['e1', 'sales.order-confirmed.v1', 'SO-1'],
        ['e2', 'sales.order-cancelled.v1', 'SO-2'],
      ] as const) {
        await uow.connection.run(
          `INSERT INTO core_outbox (id, event_name, payload, company_id, correlation_id, occurred_at, event_type, aggregate_id, available_at)
           VALUES (?, ?, '{"secret":1}', 'c1', 'c', ?, ?, ?, ?)`,
          [id, name, now, name.replace(/\.v1$/, ''), agg, now]
        )
      }
    })
    expect(await relay.runOnce()).toBe(1)
    expect(sent).toEqual([
      {
        channel: 'company/c1/sales',
        payload: { type: 'event', event: 'sales.order-confirmed.v1', aggregateId: 'SO-1' },
      },
    ])
  })

  it('yayımlayıcı hatası turu bozmaz', async () => {
    const relay = new RealtimeRelay({
      tx,
      logger,
      now: () => clock.now(),
      broadcaster: {
        broadcast: () => {
          throw new Error('bağlantı yok')
        },
      },
      realtimeEvents: () => new Set(),
    })
    await relay.runOnce()
    clock.advance(1000)
    await as('u-a', 'c1', () => notifications.notify(['u-b'], { kind: 'sales.x', title: 'A' }))
    expect(await relay.runOnce()).toBe(0)
  })
})
