/** Kasa ekranının davranışı: yanıt alınamayan satış, çevrim dışı kuyruk ve onay akışı (sunucu taklit edilir). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
// @ts-expect-error tarayıcı modülü tip bildirimi taşımaz
import { registerPosTerminal } from '../../../packages/ui/js/components/pos_terminal.js'

const item = { variantId: 'v1', code: 'SU', name: 'Su', category: 'İçecek', saleUomCode: 'C62', tracked: false, prices: [{ uomCode: 'C62', price: '10.00' }], barcodes: [{ barcode: '8690001', uomCode: 'C62', qty: '1' }] }
const state = { register: { id: 'k1' }, canSell: true, shift: { id: 's1' }, fiscal: 'provider', managers: [{ id: 'm1' }], parked: [], invoiceLimit: '12000', discountLimit: '10', offlineHours: 24 }

type Handler = (body: Record<string, unknown>) => { status: number; body: unknown } | Promise<never>
let handlers: Record<string, Handler>
let sent: Array<{ path: string; body: Record<string, unknown> }>
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let till: any

const down = () => Promise.reject(new TypeError('fetch failed'))
const settle = () => vi.advanceTimersByTimeAsync(300)

beforeEach(async () => {
  vi.useFakeTimers()
  const store = new Map<string, string>()
  sent = []
  handlers = { state: () => ({ status: 200, body: state }), catalog: () => ({ status: 200, body: [item] }), prices: () => ({ status: 200, body: [{ unitPrice: '10.00' }] }) }
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) })
  vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} })
  vi.stubGlobal('navigator', { onLine: true })
  vi.stubGlobal('document', { cookie: '', querySelector: () => null })
  vi.stubGlobal('fetch', async (url: string, init: { body?: string }) => {
    const path = url.replace('/till/', '')
    const body = init.body ? (JSON.parse(init.body) as Record<string, unknown>) : {}
    sent.push({ path, body })
    const answer = await handlers[path]!(body)
    return { ok: answer.status < 400, status: answer.status, redirected: false, headers: new Headers({ 'content-type': 'application/json' }), json: async () => answer.body }
  })
  registerPosTerminal({ data: (_: string, factory: (config: unknown) => unknown) => (till = factory({ state, base: '/till', canPrint: true })), store: () => undefined })
  Object.assign(till, { $watch: () => {}, $nextTick: () => {}, $refs: {}, $root: { querySelector: () => null } })
  till.init()
  await settle()
})
afterEach(() => {
  till.destroy()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const ring = async () => {
  till.term = '2*8690001'
  till.submitSearch()
  await settle()
  till.openPay()
  till.addPayment('cash', 5000n)
  await settle()
}

describe('kasa ekranı', () => {
  it('barkodla ekler, para üstünü bulur, satışı bitirir', async () => {
    handlers.checkout = () => ({ status: 200, body: { id: 'r1', number: 'F-1', total: '20.00' } })
    await ring()
    expect([till.total(), till.due(), till.change()]).toEqual([2000n, 0n, 3000n])
    await till.complete()
    expect(sent.find((s) => s.path === 'checkout')!.body).toMatchObject({ lines: [{ variantId: 'v1', qty: '2.000' }], payments: [{ method: 'cash', amount: '20.00', tendered: '50.00' }] })
    expect(till).toMatchObject({ dialog: 'done', done: { number: 'F-1', change: 3000n }, cart: { lines: [], locked: '' } })
  })

  it('yanıt alınamayan satış değiştirilemez; çevrim dışı saklanır ve aynı kimlikle bir kez gönderilir', async () => {
    handlers.checkout = down
    handlers.state = down
    await ring()
    const { uuid } = till.cart
    await till.complete()
    expect(till).toMatchObject({ online: false, cart: { locked: 'sent' } })
    till.setQty(0, '5')
    till.removePayment(0)
    expect(till.total()).toBe(2000n)
    expect(till.pay.list).toHaveLength(1)
    await till.complete()
    expect(till.queue).toMatchObject([{ total: '20.00', sale: { uuid, offlineAt: expect.any(String) } }])
    expect(till.cart).toMatchObject({ lines: [], locked: '' })

    handlers.state = () => ({ status: 200, body: state })
    handlers.sync = () => ({ status: 200, body: { results: [{ uuid, ok: true }] } })
    await vi.advanceTimersByTimeAsync(15_000)
    expect(till.queue).toEqual([])
    await vi.advanceTimersByTimeAsync(30_000)
    expect(sent.filter((s) => s.path === 'sync')).toHaveLength(1)
  })

  it('cihazın yanıtı belirsizse sepet kilitli kalır; ret gelince açılır', async () => {
    handlers.checkout = () => ({ status: 409, body: { message: 'Yanıt yok', fields: {}, uncertain: true } })
    await ring()
    await till.complete()
    expect(till.cart.locked).toBe('device')
    handlers.checkout = () => ({ status: 409, body: { message: 'Kâğıt bitti', fields: {} } })
    await till.complete()
    expect(till).toMatchObject({ error: 'Kâğıt bitti', cart: { locked: '' } })
  })

  it('sınırı aşan iskonto PIN ister, onayla kendiliğinden yeniden dener', async () => {
    handlers.checkout = (body) => (body.approvalId === 'a1' ? { status: 200, body: { id: 'r1', number: 'F-2', total: '20.00' } } : { status: 422, body: { message: 'Onay gerekli', fields: { approvalId: 'zorunlu' } } })
    handlers.approve = () => ({ status: 200, body: { approved: true, approvalId: 'a1' } })
    await ring()
    await till.complete()
    expect(till.dialog).toBe('approve')
    till.approval.pin = '4821'
    till.approve()
    await settle()
    expect(till).toMatchObject({ dialog: 'done', done: { number: 'F-2' }, approval: { pin: '' } })
  })
})
