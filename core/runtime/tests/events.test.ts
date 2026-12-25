import { afterEach, describe, expect, it } from 'vitest'
import { userPrincipal } from '@atlas/kernel'
import { OutboxDispatcher, SqliteOutboxStore } from '@atlas/core-messaging'
import { createWorkspace, manifestFor } from './fixtures.ts'

/**
 * Aşama 5: modüller manifest'te bildirdikleri olayları ctx.events ile
 * yayımlar/dinler; bir modülün olayı diğerine outbox üzerinden ulaşır.
 */
const v = '^1.0.0'
const EVENT = `{ kind: 'event', name: 'sales.order-confirmed.v1', type: 'sales.order-confirmed', version: 1 }`

let ws: Awaited<ReturnType<typeof createWorkspace>> | undefined
afterEach(async () => {
  await ws?.cleanup()
  ws = undefined
})

describe('Modül olay kaydı (ctx.events)', () => {
  it('Sales’in yayımladığı olay Stock tüketicisine outbox üzerinden ulaşır', async () => {
    ws = await createWorkspace()
    ws.addModule({
      id: 'sales',
      manifest: manifestFor('sales', {
        capabilities: ['events'],
        events: { publishes: [{ name: 'sales.order-confirmed.v1' }], subscribes: [] },
        permissions: ['sales.order.confirm'],
      }),
      code: `const OrderConfirmed = ${EVENT}
        export default { register(ctx) {
          ctx.events.publish.register({ event: OrderConfirmed, validate(p) { if (!p.orderId) throw new Error('orderId yok'); return p } })
          ctx.commands.register({
            command: { kind: 'command', name: 'sales.confirm-order.v1' },
            access: { permission: 'sales.order.confirm' },
            handle(input, c) { c.publish(OrderConfirmed, { orderId: input.orderId }, { aggregateId: input.orderId }) },
          })
        } }`,
    })
    ws.addModule({
      id: 'stock',
      manifest: manifestFor('stock', {
        dependencies: { required: { sales: v }, optional: {} },
        capabilities: ['events'],
        events: { publishes: [], subscribes: ['sales.order-confirmed.v1'] },
      }),
      code: `export default { register(ctx) {
          ctx.events.subscribe.register({ name: 'stock.reserve-on-order-confirmed', event: ${EVENT}, handle(e) { globalThis.__stockReceived.push(e.payload) } })
        } }`,
    })
    await ws.installAndEnable('sales', 'stock')
    const { runtime, bus, events, logger, ids } = ws.createRuntime()
    await runtime.start()
    expect(events.publishers().map((p) => `${p.owner}:${p.event.name}`)).toEqual(['sales:sales.order-confirmed.v1'])
    expect(events.subscribers().map((s) => `${s.owner}:${s.name}`)).toEqual(['stock:stock.reserve-on-order-confirmed'])

    const received: unknown[] = []
    ;(globalThis as { __stockReceived?: unknown[] }).__stockReceived = received
    const editor = userPrincipal('u-1', { permissions: ['sales.order.confirm'] })
    await ws.context.run({ principal: editor, companyId: 'co-A' }, () =>
      bus.dispatch({ kind: 'command', name: 'sales.confirm-order.v1' }, { orderId: 'o-7' })
    )
    // Yayımcı şeması yayım anında uygulanır
    await expect(
      ws.context.run({ principal: editor, companyId: 'co-A' }, () => bus.dispatch({ kind: 'command', name: 'sales.confirm-order.v1' }, {}))
    ).rejects.toThrow(/şemaya uymuyor/)

    const dispatcher = new OutboxDispatcher({
      store: new SqliteOutboxStore({ tx: ws.tx }),
      events,
      tx: ws.tx,
      context: ws.context,
      commands: bus,
      queries: bus,
      ids,
      logger,
    })
    expect(await dispatcher.drain()).toMatchObject({ claimed: 1, delivered: 1 })
    expect(received).toEqual([{ orderId: 'o-7' }])

    await runtime.stop()
    delete (globalThis as { __stockReceived?: unknown[] }).__stockReceived
  })

  it('"events" kabiliyeti veya manifest bildirimi olmadan kayıt reddedilir ve modülün kayıtları geri alınır', async () => {
    ws = await createWorkspace()
    ws.addModule({
      id: 'nocap',
      manifest: manifestFor('nocap', { permissions: [] }),
      code: `export default { register(ctx) { ctx.events.subscribe.register({ name: 'nocap.x', event: ${EVENT}, handle() {} }) } }`,
    })
    ws.addModule({
      id: 'undeclared',
      manifest: manifestFor('undeclared', { capabilities: ['events'], events: { publishes: [], subscribes: [] } }),
      code: `export default { register(ctx) { ctx.events.subscribe.register({ name: 'undeclared.x', event: ${EVENT}, handle() {} }) } }`,
    })
    ws.addModule({
      id: 'partial',
      manifest: manifestFor('partial', { capabilities: ['events'], events: { publishes: [], subscribes: ['sales.order-confirmed.v1'] } }),
      code: `export default { register(ctx) {
        ctx.events.subscribe.register({ name: 'partial.ok', event: ${EVENT}, handle() {} })
        throw new Error('kayıt yarıda kaldı')
      } }`,
    })
    ws.addModule({
      id: 'nojobs',
      manifest: manifestFor('nojobs'),
      code: `export default { register(ctx) { ctx.jobs.schedule({ name: 'nojobs.x', job: { name: 'nojobs.x' }, cron: '* * * * *' }) } }`,
    })
    ws.addModule({
      id: 'noext',
      manifest: manifestFor('noext'),
      code: `export default { register(ctx) { ctx.extensions.declare({ name: 'noext.x', kind: 'decision' }) } }`,
    })
    await ws.installAndEnable('nocap', 'undeclared', 'partial', 'nojobs', 'noext')
    const { runtime, events } = ws.createRuntime()
    await runtime.start()
    const status = Object.fromEntries(runtime.status().map((s) => [s.id, s]))
    expect(status.nocap).toMatchObject({ state: 'FAILED', failure: { reason: expect.stringMatching(/"events" kabiliyeti/) } })
    expect(status.nojobs).toMatchObject({ state: 'FAILED', failure: { reason: expect.stringMatching(/"jobs" kabiliyeti/) } })
    expect(status.noext).toMatchObject({ state: 'FAILED', failure: { reason: expect.stringMatching(/"extensions" kabiliyeti/) } })
    expect(status.undeclared).toMatchObject({ state: 'FAILED', failure: { reason: expect.stringMatching(/events.subscribes/) } })
    expect(status.partial).toMatchObject({ state: 'FAILED' })
    expect(events.subscribers()).toEqual([])
    await runtime.stop()
  })
})
