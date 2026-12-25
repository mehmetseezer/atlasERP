import { afterEach, describe, expect, it } from 'vitest'
import { ConflictError } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'
import { createMessagingFixture } from './helpers.ts'

type Fixture = Awaited<ReturnType<typeof createMessagingFixture>>
let f: Fixture | undefined
afterEach(async () => {
  await f?.cleanup()
  f = undefined
})

const Create = defineCommand<{ name: string; tags?: string[] }, { id: string; number: string }>('sales.create-order.v1')
const Peek = defineQuery<void, string>('sales.peek-number.v1')
const Steal = defineQuery<void, string>('sales.steal-number.v1')

async function setup(options: Pick<NonNullable<Parameters<typeof createMessagingFixture>[0]>, 'protection'> = {}) {
  let counter = 0
  const fx = await createMessagingFixture({
    ...options,
    sequences: {
      next: async (code) => `${code}#${++counter}`,
      preview: async (code) => `${code}#${counter + 1}`,
    },
  })
  let calls = 0
  fx.bus.registerCommand('sales', {
    command: Create,
    access: { public: true },
    handle: async (_input, ctx) => {
      calls++
      return { id: ctx.newId(), number: await ctx.sequences.next('sales.order') }
    },
  })
  fx.bus.registerQuery('sales', { query: Peek, access: { public: true }, handle: (_i, ctx) => ctx.sequences.preview('sales.order') })
  fx.bus.registerQuery('sales', { query: Steal, access: { public: true }, handle: (_i, ctx) => ctx.sequences.next('sales.order') })
  f = fx
  return { fx, calls: () => calls }
}

describe('command tekrar koruması', () => {
  it('aynı anahtar ve girdiyle ilk sonucu döner, handler bir kez çalışır', async () => {
    const { fx, calls } = await setup()
    const run = (input: { name: string; tags?: string[] }) =>
      fx.as(fx.editor, 'c1', () => fx.bus.dispatch(Create, input, { idempotencyKey: 'form-123' }))
    const first = await run({ name: 'A', tags: ['x'] })
    const second = await run({ tags: ['x'], name: 'A' })
    expect(second).toEqual(first)
    expect(calls()).toBe(1)
  })

  it('aynı anahtar farklı girdiyle çakışma hatası verir', async () => {
    const { fx } = await setup()
    await fx.as(fx.editor, 'c1', () => fx.bus.dispatch(Create, { name: 'A' }, { idempotencyKey: 'k' }))
    await expect(fx.as(fx.editor, 'c1', () => fx.bus.dispatch(Create, { name: 'B' }, { idempotencyKey: 'k' }))).rejects.toBeInstanceOf(
      ConflictError
    )
  })

  it('anahtar şirket bazındadır; anahtarsız çağrılar her seferinde çalışır', async () => {
    const { fx, calls } = await setup()
    await fx.as(fx.editor, 'c1', () => fx.bus.dispatch(Create, { name: 'A' }, { idempotencyKey: 'k' }))
    await fx.as(fx.editor, 'c2', () => fx.bus.dispatch(Create, { name: 'A' }, { idempotencyKey: 'k' }))
    await fx.as(fx.editor, 'c1', () => fx.bus.dispatch(Create, { name: 'A' }))
    await fx.as(fx.editor, 'c1', () => fx.bus.dispatch(Create, { name: 'A' }))
    expect(calls()).toBe(4)
  })

  it('handler hata verirse anahtar kaydedilmez', async () => {
    const { fx } = await setup()
    let fail = true
    fx.bus.registerCommand('sales', {
      command: defineCommand<void, string>('sales.flaky.v1'),
      access: { public: true },
      handle: () => {
        if (fail) throw new Error('geçici')
        return 'ok'
      },
    })
    const Flaky = defineCommand<void, string>('sales.flaky.v1')
    await expect(fx.as(fx.editor, 'c1', () => fx.bus.dispatch(Flaky, undefined, { idempotencyKey: 'k' }))).rejects.toThrow('geçici')
    fail = false
    expect(await fx.as(fx.editor, 'c1', () => fx.bus.dispatch(Flaky, undefined, { idempotencyKey: 'k' }))).toBe('ok')
  })

  it('saklanan sonuç şifrelenir, tekrarında açılır', async () => {
    const reverse = (value: string) => [...value].reverse().join('')
    const results = { seal: (v: string, field: string) => `${field}|${reverse(v)}`, open: (v: string, field: string) => reverse(v.slice(field.length + 1)) }
    const { fx } = await setup({ protection: { for: () => ({ secrets: {} as never, crypto: {} as never }), results } })
    const run = () => fx.as(fx.editor, 'c1', () => fx.bus.dispatch(Create, { name: 'A' }, { idempotencyKey: 'k' }))
    const first = await run()
    const [row] = await fx.tx.connectionForRead().all<{ result: string }>('SELECT result FROM core_idempotency')
    expect(row!.result).not.toContain(first.id)
    expect(await run()).toEqual(first)
  })

  it('geçersiz anahtarı reddeder ve kayıtlar saklama süresi sonunda silinir', async () => {
    const { fx } = await setup()
    await expect(fx.as(fx.editor, 'c1', () => fx.bus.dispatch(Create, { name: 'A' }, { idempotencyKey: 'boş luk' }))).rejects.toThrow(
      /anahtar/
    )
    await fx.as(fx.editor, 'c1', () => fx.bus.dispatch(Create, { name: 'A' }, { idempotencyKey: 'k' }))
    const DAY = 86_400_000
    fx.clock.advance(2 * DAY)
    expect((await fx.dispatcher.purge({ doneMs: DAY, inboxMs: DAY })).idempotency).toBe(1)
  })
})

describe('handler bağlamında numaralandırma', () => {
  it('query önizleme alabilir ama kesin numara alamaz', async () => {
    const { fx } = await setup()
    expect(await fx.as(fx.editor, 'c1', () => fx.bus.ask(Peek, undefined))).toBe('sales.order#1')
    await expect(fx.as(fx.editor, 'c1', () => fx.bus.ask(Steal, undefined))).rejects.toThrow(/preview/)
  })
})
