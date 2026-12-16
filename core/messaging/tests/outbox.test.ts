import { afterEach, describe, expect, it } from 'vitest'
import { ConflictError, ValidationError } from '@atlas/kernel'
import { defineCommand, defineEvent, type EventEnvelope } from '@atlas/sdk'
import { createMessagingFixture, type MessagingFixtureOptions } from './helpers.ts'

/**
 * PDF 6.2–6.5 ve Aşama 5 çıkış ölçütü: outbox'tan teslimat / retry /
 * dead-letter, inbox ile idempotent tüketim, aggregate sırası.
 */
interface OrderConfirmed {
  orderId: string
  total: number
}
const OrderConfirmedV1 = defineEvent<OrderConfirmed>('sales.order-confirmed.v1')
const ReservationFailedV1 = defineEvent<{ orderId: string }>('stock.reservation-failed.v1')
const ConfirmOrder = defineCommand<{ orderId: string; total?: number; fail?: boolean }, void>('sales.confirm-order.v1')

const DAY = 24 * 60 * 60 * 1000
type Fixture = Awaited<ReturnType<typeof createMessagingFixture>>
let fx: Fixture | undefined
afterEach(async () => {
  await fx?.cleanup()
  fx = undefined
})

async function setup(dispatcher: MessagingFixtureOptions['dispatcher'] = {}) {
  fx = await createMessagingFixture({
    publishes: { sales: [OrderConfirmedV1.name], stock: [ReservationFailedV1.name] },
    subscribes: { stock: [OrderConfirmedV1.name], accounting: [OrderConfirmedV1.name], sales: [ReservationFailedV1.name] },
    dispatcher,
  })
  const f = fx
  f.bus.registerCommand('sales', {
    command: ConfirmOrder,
    access: { permission: 'sales.order.confirm' },
    handle(input, ctx) {
      ctx.publish(OrderConfirmedV1, { orderId: input.orderId, total: input.total ?? 100 }, { aggregateId: input.orderId })
      if (input.fail) throw new ConflictError('sipariş onaylanamadı')
    },
  })
  const confirm = (orderId: string, extra: { total?: number; fail?: boolean } = {}) =>
    f.as(f.editor, 'co-A', () => f.bus.dispatch(ConfirmOrder, { orderId, ...extra }))
  return { f, confirm }
}

describe('Outbox ve inbox saklama süresi', () => {
  it('eski teslim edilmiş olayları ve inbox kayıtlarını siler; bekleyen/dead olayları, onların inbox kayıtlarını ve aggregate’in son seq’ini korur', async () => {
    const { f, confirm } = await setup({ maxAttempts: 1 })
    f.events.registerSubscriber('stock', { name: 'stock.reserve', event: OrderConfirmedV1, handle: () => {} })
    f.events.registerSubscriber('accounting', {
      name: 'accounting.book',
      event: OrderConfirmedV1,
      handle: (e) => {
        if (e.aggregateId === 'o-dead') throw new Error('muhasebe kapalı')
      },
    })
    await confirm('o-1')
    await confirm('o-1')
    await confirm('o-2')
    await confirm('o-dead')
    await f.dispatcher.drain()
    expect((await f.outbox()).map((r) => [r.aggregate_id, r.seq, r.status])).toEqual([
      ['o-1', 1, 'done'],
      ['o-1', 2, 'done'],
      ['o-2', 1, 'done'],
      ['o-dead', 1, 'dead'],
    ])
    expect(await f.inbox()).toHaveLength(7)

    // Saklama süresi dolmadan hiçbir şey silinmez
    expect(await f.dispatcher.purge({ doneMs: DAY, inboxMs: DAY })).toEqual({ outbox: 0, inbox: 0, idempotency: 0 })

    f.clock.advance(2 * DAY)
    expect(await f.dispatcher.purge({ doneMs: DAY, inboxMs: DAY })).toEqual({ outbox: 1, inbox: 6, idempotency: 0 })
    expect((await f.outbox()).map((r) => [r.aggregate_id, r.seq, r.status])).toEqual([
      ['o-1', 2, 'done'],
      ['o-2', 1, 'done'],
      ['o-dead', 1, 'dead'],
    ])
    // Dead olayın başarılı tüketicisinin kaydı korunur: yeniden denemede tekrar işlenmez
    expect(await f.inbox()).toEqual([{ consumer: 'stock.reserve', event_id: expect.any(String) }])

    // Son seq korunduğu için aggregate'in sırası kesintisiz devam eder
    await confirm('o-1')
    expect((await f.outbox()).find((r) => r.aggregate_id === 'o-1' && r.status === 'pending')).toMatchObject({ seq: 3 })
  })

  it('retention tanımlıysa dispatcher temizliği aralıkla kendisi çalıştırır', async () => {
    const { f, confirm } = await setup({ retention: { doneMs: DAY, inboxMs: DAY, intervalMs: DAY } })
    f.events.registerSubscriber('stock', { name: 'stock.reserve', event: OrderConfirmedV1, handle: () => {} })
    await confirm('o-1')
    await confirm('o-1')
    await f.dispatcher.drain()
    f.clock.advance(2 * DAY)
    f.dispatcher.start()
    for (let i = 0; i < 100 && (await f.outbox()).length > 1; i++) await new Promise((r) => setTimeout(r, 5))
    expect((await f.outbox()).map((r) => r.seq)).toEqual([2])
  })
})

describe('Transactional outbox → dispatcher → inbox', () => {
  it('olay zarfını (PDF 6.3) aynı transaction’da yazar ve commit sonrası tüketicilere teslim eder', async () => {
    const { f, confirm } = await setup()
    const received: Array<EventEnvelope<OrderConfirmed>> = []
    f.events.registerSubscriber('stock', { name: 'stock.reserve-on-order-confirmed', event: OrderConfirmedV1, handle: (e) => void received.push(e) })

    await confirm('o-1')
    expect((await f.outbox())).toMatchObject([
      {
        event_name: 'sales.order-confirmed.v1',
        event_type: 'sales.order-confirmed',
        event_version: 1,
        status: 'pending',
        aggregate_id: 'o-1',
        seq: 1,
        company_id: 'co-A',
        actor_id: 'u-editor',
        correlation_id: 'corr-1',
        causation_id: null,
      },
    ])

    expect(await f.dispatcher.drain()).toMatchObject({ claimed: 1, delivered: 1, retried: 0, dead: 0 })
    expect(received).toHaveLength(1)
    expect(received[0]).toMatchObject({
      name: 'sales.order-confirmed.v1',
      type: 'sales.order-confirmed',
      version: 1,
      companyId: 'co-A',
      actorId: 'u-editor',
      aggregateId: 'o-1',
      seq: 1,
      correlationId: 'corr-1',
      causationId: null,
      payload: { orderId: 'o-1', total: 100 },
      attempt: 1,
    })
    expect(Object.isFrozen(received[0])).toBe(true)
    expect((await f.outbox())[0]).toMatchObject({ status: 'done' })
    expect((await f.inbox())).toEqual([{ consumer: 'stock.reserve-on-order-confirmed', event_id: received[0]!.eventId }])
  })

  it('handler hata verirse aggregate değişikliği ile outbox kaydı birlikte geri alınır; hiçbir şey teslim edilmez', async () => {
    const { f, confirm } = await setup()
    let calls = 0
    f.events.registerSubscriber('stock', { name: 'stock.reserve', event: OrderConfirmedV1, handle: () => void calls++ })
    await expect(confirm('o-1', { fail: true })).rejects.toBeInstanceOf(ConflictError)
    expect((await f.outbox())).toEqual([])
    await f.dispatcher.drain()
    expect(calls).toBe(0)
  })

  it('tüketici Execution Context’i zarftaki company/actor/correlation ile kurulur (PDF 3.8)', async () => {
    const { f, confirm } = await setup()
    let seen: unknown
    f.events.registerSubscriber('stock', {
      name: 'stock.reserve',
      event: OrderConfirmedV1,
      handle: () => {
        const state = f.context.get()
        seen = { companyId: state.companyId, correlationId: state.correlationId, principal: state.principal, uow: Boolean(state.uow) }
      },
    })
    await confirm('o-1')
    await f.dispatcher.drain()
    expect(seen).toMatchObject({
      companyId: 'co-A',
      correlationId: 'corr-1',
      principal: { kind: 'system', onBehalfOf: 'u-editor' },
      uow: true,
    })
  })

  it('tekrar teslimat (en az bir kez) tüketicide etkisizdir: inbox event_id’yi bir kez işler (PDF 6.4)', async () => {
    const { f, confirm } = await setup()
    let calls = 0
    f.events.registerSubscriber('stock', { name: 'stock.reserve', event: OrderConfirmedV1, handle: () => void calls++ })
    await confirm('o-1')
    await f.dispatcher.drain()
    // İşçinin teslimattan sonra, 'done' işaretinden önce çöktüğünü canlandır: olay yeniden pending.
    await f.db.writer.run(`UPDATE core_outbox SET status = 'pending'`)
    expect(await f.dispatcher.drain()).toMatchObject({ claimed: 1, delivered: 1 })
    expect(calls).toBe(1)
    const [record] = await f.store.list('done')
    const subscriber = f.events.subscribersFor(OrderConfirmedV1.name)[0]!
    expect(await f.dispatcher.deliver(subscriber, record!)).toBe('duplicate')
    expect(calls).toBe(1)
  })

  it('tüketici hatası: üstel geri çekilmeyle yeniden dener, başarılı tüketici tekrar çalışmaz, azami denemede dead-letter (PDF 6.4)', async () => {
    const { f, confirm } = await setup({ maxAttempts: 3, backoffBaseMs: 1000 })
    let stockCalls = 0
    let accountingCalls = 0
    f.events.registerSubscriber('stock', { name: 'stock.reserve', event: OrderConfirmedV1, handle: () => void stockCalls++ })
    f.events.registerSubscriber('accounting', {
      name: 'accounting.post-entry',
      event: OrderConfirmedV1,
      handle: () => {
        accountingCalls++
        throw new Error('muhasebe servisi kapalı')
      },
    })
    await confirm('o-1')
    const start = f.clock.now().getTime()

    expect(await f.dispatcher.runOnce()).toMatchObject({ claimed: 1, retried: 1 })
    let [row] = (await f.outbox())
    expect(row).toMatchObject({ status: 'pending', attempts: 1, last_error: 'accounting.post-entry: muhasebe servisi kapalı' })
    expect(Date.parse(row!.available_at as string) - start).toBe(1000)

    // Geri çekilme süresi dolmadan yeniden talep edilmez
    expect(await f.dispatcher.runOnce()).toMatchObject({ claimed: 0 })
    f.clock.advance(1000)
    expect(await f.dispatcher.runOnce()).toMatchObject({ claimed: 1, retried: 1 })
    ;[row] = (await f.outbox())
    expect(row).toMatchObject({ status: 'pending', attempts: 2 })
    expect(Date.parse(row!.available_at as string) - f.clock.now().getTime()).toBe(2000)

    f.clock.advance(2000)
    expect(await f.dispatcher.runOnce()).toMatchObject({ claimed: 1, dead: 1 })
    ;[row] = (await f.outbox())
    expect(row).toMatchObject({ status: 'dead', attempts: 3 })
    expect(stockCalls).toBe(1)
    expect(accountingCalls).toBe(3)
    expect(f.logs).toContainEqual(expect.objectContaining({ alert: 'outbox.dead-letter', event: 'sales.order-confirmed.v1', attempts: 3 }))
    expect(await f.store.status(f.clock.now())).toMatchObject({ pending: 0, dead: 1 })

    // Operatör: atlas outbox:retry → yeniden kuyruğa alınır, sayaç sıfırlanır
    expect(await f.store.retry(row!.id as string, f.clock.now())).toBe(true)
    expect((await f.outbox())[0]).toMatchObject({ status: 'pending', attempts: 0 })
    expect(await f.dispatcher.runOnce()).toMatchObject({ claimed: 1, retried: 1 })
    expect(stockCalls).toBe(1)
  })

  it('aynı aggregate’in olayları sırayla işlenir; farklı aggregate beklemez (PDF 6.4)', async () => {
    const { f, confirm } = await setup({ maxAttempts: 5 })
    const order: string[] = []
    let failFirst = true
    f.events.registerSubscriber('stock', {
      name: 'stock.reserve',
      event: OrderConfirmedV1,
      handle: (e) => {
        if (e.payload.orderId === 'o-1' && e.seq === 1 && failFirst) {
          failFirst = false
          throw new Error('geçici hata')
        }
        order.push(`${e.payload.orderId}#${e.seq}`)
      },
    })
    await confirm('o-1', { total: 1 })
    await confirm('o-1', { total: 2 })
    await confirm('o-2', { total: 3 })
    expect((await f.outbox()).map((r) => [r.aggregate_id, r.seq])).toEqual([
      ['o-1', 1],
      ['o-1', 2],
      ['o-2', 1],
    ])

    // o-1#1 başarısız → o-1#2 bekler; o-2#1 teslim edilir
    expect(await f.dispatcher.runOnce()).toMatchObject({ claimed: 2, delivered: 1, retried: 1 })
    expect(await f.dispatcher.runOnce()).toMatchObject({ claimed: 0 })
    expect(order).toEqual(['o-2#1'])
    f.clock.advance(1000)
    await f.dispatcher.drain()
    expect(order).toEqual(['o-2#1', 'o-1#1', 'o-1#2'])
  })

  it('kirası dolan (çöken işçi) olay yeniden talep edilir', async () => {
    const { f, confirm } = await setup({ leaseMs: 5000 })
    let calls = 0
    f.events.registerSubscriber('stock', { name: 'stock.reserve', event: OrderConfirmedV1, handle: () => void calls++ })
    await confirm('o-1')
    const claimed = await f.store.claim(f.clock.now(), 5000, 10)
    expect(claimed).toHaveLength(1)
    expect(await f.dispatcher.runOnce()).toMatchObject({ claimed: 0 })
    f.clock.advance(5000)
    expect(await f.dispatcher.runOnce()).toMatchObject({ claimed: 1, delivered: 1 })
    expect(calls).toBe(1)
    expect((await f.outbox())[0]).toMatchObject({ status: 'done', attempts: 2 })
  })

  it('tüketicinin yayımladığı olay causationId ile zincirlenir ve aynı aktörü taşır (PDF 6.6 telafi akışı)', async () => {
    const { f, confirm } = await setup()
    const failures: Array<EventEnvelope<{ orderId: string }>> = []
    f.events.registerSubscriber('stock', {
      name: 'stock.reserve',
      event: OrderConfirmedV1,
      handle: (e, ctx) => ctx.publish(ReservationFailedV1, { orderId: e.payload.orderId }, { aggregateId: e.payload.orderId }),
    })
    f.events.registerSubscriber('sales', { name: 'sales.mark-pending', event: ReservationFailedV1, handle: (e) => void failures.push(e) })
    await confirm('o-1')
    await f.dispatcher.drain()
    const [confirmed] = await f.store.list('done', 1)
    expect(failures).toHaveLength(1)
    expect(failures[0]).toMatchObject({
      causationId: confirmed!.id,
      correlationId: 'corr-1',
      actorId: 'u-editor',
      companyId: 'co-A',
      aggregateId: 'o-1',
      seq: 2,
    })
  })

  it('tüketici hatası tüketicinin yan etkilerini ve inbox kaydını birlikte geri alır', async () => {
    const { f, confirm } = await setup({ maxAttempts: 5 })
    let attempt = 0
    f.events.registerSubscriber('stock', {
      name: 'stock.reserve',
      event: OrderConfirmedV1,
      handle: (e, ctx) => {
        ctx.publish(ReservationFailedV1, { orderId: e.payload.orderId })
        if (++attempt === 1) throw new Error('ilk deneme başarısız')
      },
    })
    await confirm('o-1')
    await f.dispatcher.runOnce()
    expect((await f.inbox())).toEqual([])
    expect((await f.outbox()).filter((r) => r.event_name === ReservationFailedV1.name)).toEqual([])
    f.clock.advance(1000)
    await f.dispatcher.runOnce()
    expect((await f.inbox())).toHaveLength(1)
    expect((await f.outbox()).filter((r) => r.event_name === ReservationFailedV1.name)).toHaveLength(1)
  })

  it('commit sonrası süreç içi bildirim dispatcher’ı polling beklemeden uyandırır (PDF 6.5)', async () => {
    const { f, confirm } = await setup({ pollIntervalMs: 60_000 })
    const delivered = new Promise<EventEnvelope<OrderConfirmed>>((resolve) =>
      f.events.registerSubscriber('stock', { name: 'stock.reserve', event: OrderConfirmedV1, handle: (e) => resolve(e) })
    )
    f.dispatcher.start()
    await new Promise((r) => setTimeout(r, 20)) // ilk boş tur
    await confirm('o-1')
    const envelope = await Promise.race([delivered, new Promise((_, reject) => setTimeout(() => reject(new Error('uyanmadı')), 2000))])
    expect(envelope).toMatchObject({ aggregateId: 'o-1' })
    await f.dispatcher.stop()
    // Dispatcher döngüsü isteğin bağlamını devralmaz
    expect(f.dispatcher.started).toBe(false)
  })

  it('tüketicisi olmayan olay doğrudan done olur', async () => {
    const { f, confirm } = await setup()
    await confirm('o-1')
    expect(await f.dispatcher.drain()).toMatchObject({ delivered: 1 })
    expect((await f.outbox())[0]).toMatchObject({ status: 'done' })
  })
})

describe('Olay sözleşmeleri ve kayıt kuralları', () => {
  it('manifest’te bildirilmemiş olay yayımlanamaz; yayımcı şeması payload’ı doğrular', async () => {
    const { f, confirm } = await setup()
    f.events.registerPublisher('sales', {
      event: OrderConfirmedV1,
      validate(payload) {
        const p = payload as OrderConfirmed
        if (typeof p.total !== 'number' || p.total < 0) throw new Error('total negatif olamaz')
        return p
      },
    })
    await expect(confirm('o-1', { total: -1 })).rejects.toBeInstanceOf(ValidationError)
    expect((await f.outbox())).toEqual([])
    await confirm('o-1', { total: 5 })
    expect((await f.outbox())).toHaveLength(1)
    // Tüketici sözleşme testi: yayımlayanın şemasına karşı (PDF 6.4)
    expect(() => f.events.validatePayload(OrderConfirmedV1.name, { orderId: 'x', total: -3 })).toThrow(ValidationError)

    f.bus.registerCommand('stock', {
      command: defineCommand<void, void>('stock.leak.v1'),
      access: { permission: 'stock.reservation.create' },
      handle: (_input, ctx) => ctx.publish(OrderConfirmedV1, { orderId: 'x', total: 1 }),
    })
    await expect(f.as(f.editor, 'co-A', () => f.bus.dispatch(defineCommand<void, void>('stock.leak.v1'), undefined))).rejects.toThrow(
      /manifest/
    )
  })

  it('tüketici adı modül önekli ve benzersiz olmalı; abonelik manifest’te bildirilmeli', async () => {
    const { f } = await setup()
    const handle = () => {}
    expect(() => f.events.registerSubscriber('stock', { name: 'reserve', event: OrderConfirmedV1, handle })).toThrow(ValidationError)
    expect(() => f.events.registerSubscriber('stock', { name: 'sales.reserve', event: OrderConfirmedV1, handle })).toThrow(ValidationError)
    expect(() => f.events.registerSubscriber('stock', { name: 'stock.x', event: ReservationFailedV1, handle })).toThrow(/subscribes/)
    f.events.registerSubscriber('stock', { name: 'stock.reserve', event: OrderConfirmedV1, handle })
    expect(() => f.events.registerSubscriber('stock', { name: 'stock.reserve', event: OrderConfirmedV1, handle })).toThrow(ConflictError)
    expect(() => f.events.registerPublisher('stock', { event: OrderConfirmedV1 })).toThrow(/publishes/)
    f.events.removeOwner('stock')
    expect(f.events.subscribers()).toEqual([])
  })

  it('defineEvent adı ayrıştırır ve geçersiz adı reddeder', () => {
    expect(OrderConfirmedV1).toMatchObject({ kind: 'event', type: 'sales.order-confirmed', version: 1 })
    expect(defineEvent('sales.order-confirmed.v12').version).toBe(12)
    expect(() => defineEvent('sales.order-confirmed')).toThrow()
    expect(() => defineEvent('Sales.x.v1')).toThrow()
  })

  it('SQLite sürümü UPDATE … RETURNING için ≥ 3.35 olarak doğrulanır', async () => {
    const { f } = await setup()
    const { isSqliteVersionAtLeast, MIN_SQLITE_VERSION } = await import('@atlas/core-data')
    const health = await f.db.health()
    expect(health.ok).toBe(true)
    expect(isSqliteVersionAtLeast(health.sqliteVersion!, MIN_SQLITE_VERSION)).toBe(true)
    expect(isSqliteVersionAtLeast('3.34.1', [3, 35])).toBe(false)
    expect(isSqliteVersionAtLeast('4.0.0', [3, 35])).toBe(true)
  })
})
