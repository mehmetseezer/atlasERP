/**
 * stock modülü, ikinci dilim (Modül Kitapçığı stock): mal kabul, sevk, backorder, lot/seri,
 * ortalama ve FIFO maliyet, negatif stok, iade ve product kabul 5 (hareket sonrası tür kilidi).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Line {
  id: string
  qtyDemand: string
  qtyDone: string
  lots: Array<{ code: string; qty: string }>
}
interface Transfer {
  id: string
  number: string
  status: string
  type: string
  version: number
  backorderOfId: string | null
  lines: Line[]
}
interface Availability {
  onHand: string
  available: string
  incoming: string
}
interface Move {
  qty: string
  value: string
  unitCost: string
  lotCode: string | null
  fromLocationPath: string
  toLocationPath: string
}

describe('Stok yönetimi · hareket ve transfer', () => {
  let harness: HttpHarness
  let companyId: string
  let warehouseId: string
  let settingsVersion: number

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'product', 'stock'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    warehouseId = (await harness.dispatch<{ id: string }>('stock.create-warehouse.v1', { code: 'MRK', name: 'Merkez' }, companyId)).id
  }, 60_000)

  afterAll(async () => {
    await harness?.close()
  })

  const run = <T>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)
  const q = <T>(name: string, input: unknown) => harness.query<T>(name, input, companyId)
  const product = async (name: string, tracking: 'none' | 'lot' | 'serial' = 'none') =>
    (await run<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', { name, type: 'stockable', uomCode: 'C62', tracking }))
  const transfer = (type: string, lines: unknown[], extra: Record<string, unknown> = {}) =>
    run<Transfer>('stock.create-transfer.v1', { type, warehouseId, scheduledDate: '2026-12-19', lines, ...extra })
  const receive = async (variantId: string, qty: string, unitCost: string, lots?: unknown[]) => {
    const t = await transfer('receipt', [{ variantId, qty, unitCost }])
    await run('stock.confirm-transfer.v1', { id: t.id })
    return run<{ transfer: Transfer; backorder: Transfer | null }>('stock.validate-transfer.v1', {
      id: t.id,
      ...(lots ? { lines: [{ lineId: t.lines[0]!.id, qtyDone: qty, lots }] } : {}),
    })
  }
  const setSettings = async (patch: Record<string, unknown>) => {
    const s = await q<Record<string, unknown> & { version: number }>('stock.get-settings.v1', {})
    const saved = await run<{ version: number }>('stock.update-settings.v1', { ...s, ...patch })
    settingsVersion = saved.version
  }

  it('ortalama maliyet: 100 × 10,00 ve 100 × 12,00 sonrası 50 çıkış 550,00 değerlenir (kabul 1)', async () => {
    const p = await product('Vida')
    const v = p.variants[0]!.id
    await receive(v, '100', '10')
    const r = await receive(v, '100', '12')
    expect(r.transfer.status).toBe('done')
    expect((await q<{ unitCost: string }>('stock.get-unit-cost.v1', { variantId: v })).unitCost).toBe('11.0000')
    const d = await transfer('delivery', [{ variantId: v, qty: '50' }])
    expect((await run<Transfer>('stock.confirm-transfer.v1', { id: d.id })).status).toBe('ready')
    await run('stock.validate-transfer.v1', { id: d.id })
    const moves = await q<Move[]>('stock.list-moves.v1', { transferId: d.id })
    expect(moves).toHaveLength(1)
    expect(moves[0]).toMatchObject({ qty: '50.000', value: '550.00', fromLocationPath: 'MRK', toLocationPath: 'SANAL/MUSTERI' })
    expect((await q<Availability>('stock.get-availability.v1', { variantId: v })).onHand).toBe('150.000')
    // İş kuralı 7: hareket gördükten sonra maliyet yöntemi değişmez.
    await expect(setSettings({ defaultCostMethod: 'fifo' })).rejects.toThrow(/Geçersiz girdi/)
  })

  it('negatif stok kapalıyken fazla çıkış reddedilir; emir stok bekler, stok gelince hazır olur (kabul 2)', async () => {
    const v = (await product('Somun')).variants[0]!.id
    await receive(v, '5', '10')
    const d = await transfer('delivery', [{ variantId: v, qty: '8' }])
    expect((await run<Transfer>('stock.confirm-transfer.v1', { id: d.id })).status).toBe('waiting')
    await expect(run('stock.validate-transfer.v1', { id: d.id })).rejects.toThrow(/Negatif stok kapalı/)
    await receive(v, '5', '10')
    expect((await q<Transfer>('stock.get-transfer.v1', { id: d.id })).status).toBe('ready')
  })

  it('negatif stok açıkken eksiye çıkışa izin verilir; giriş gelince düzeltme kaydı oluşur (kabul 2)', async () => {
    await setSettings({ negativeStock: true })
    const v = (await product('Pul')).variants[0]!.id
    await receive(v, '10', '10')
    const d = await transfer('delivery', [{ variantId: v, qty: '15' }])
    await run('stock.confirm-transfer.v1', { id: d.id })
    await run('stock.validate-transfer.v1', { id: d.id })
    expect((await q<Availability>('stock.get-availability.v1', { variantId: v })).onHand).toBe('-5.000')
    const r = await receive(v, '10', '12')
    const moves = await q<Move[]>('stock.list-moves.v1', { transferId: r.transfer.id })
    expect(moves[0]!.value).toBe('120.00')
    await setSettings({ negativeStock: false })
    expect(settingsVersion).toBeGreaterThan(1)
  })

  it('kısmi sevk: 10 adetten 6 doğrulanır, 4 için backorder açılır; olay 6 adetle yayınlanır (kabul 3)', async () => {
    const v = (await product('Kablo')).variants[0]!.id
    await receive(v, '20', '5')
    const d = await transfer('delivery', [{ variantId: v, qty: '10', sourceLineId: 'SL-1' }], { source: { type: 'sales.order', id: 'SO-1', no: 'SS-2026-00001' } })
    await run('stock.confirm-transfer.v1', { id: d.id })
    const r = await run<{ transfer: Transfer; backorder: Transfer | null }>('stock.validate-transfer.v1', {
      id: d.id,
      lines: [{ lineId: d.lines[0]!.id, qtyDone: '6' }],
    })
    expect(r.transfer.lines[0]).toMatchObject({ qtyDemand: '10.000', qtyDone: '6.000' })
    expect(r.backorder).toMatchObject({ status: 'ready', backorderOfId: d.id })
    expect(r.backorder!.lines[0]!.qtyDemand).toBe('4.000')
    const bySource = await q<Transfer[]>('stock.list-transfers-by-source.v1', { type: 'sales.order', id: 'SO-1' })
    expect(bySource.map((t) => t.status)).toEqual(['done', 'ready'])
    const outbox = await harness.drainOutbox()
    expect(outbox.dead).toBe(0)
  })

  it('seri takipli üründe aynı seri ikinci kez girilemez; lot takibinde lot zorunlu (kabul 4, kural 5)', async () => {
    const v = (await product('Telefon', 'serial')).variants[0]!.id
    await expect(receive(v, '1', '1000')).rejects.toThrow(/Geçersiz girdi/)
    await receive(v, '2', '1000', [
      { code: 'SN-1', qty: '1' },
      { code: 'SN-2', qty: '1' },
    ])
    await expect(receive(v, '1', '1000', [{ code: 'SN-1', qty: '1' }])).rejects.toThrow(/zaten stokta/)
    await expect(receive(v, '2', '1000', [{ code: 'SN-3', qty: '2' }])).rejects.toThrow(/Geçersiz girdi/)
    // Çıkışta seri verilmezse eldekinden seçilir.
    const d = await transfer('delivery', [{ variantId: v, qty: '1' }])
    await run('stock.confirm-transfer.v1', { id: d.id })
    const done = await run<{ transfer: Transfer }>('stock.validate-transfer.v1', { id: d.id })
    expect(done.transfer.lines[0]!.lots).toEqual([{ code: 'SN-1', qty: '1.000' }])
    const lots = await q<Array<{ code: string }>>('stock.get-lots.v1', { variantId: v })
    expect(lots.map((l) => l.code)).toEqual(['SN-2'])
  })

  it('hareket gören ürünün türü ve takip türü değiştirilemez (product kabul 5)', async () => {
    const p = await product('Kalem')
    await receive(p.variants[0]!.id, '3', '2')
    const tpl = await q<Record<string, unknown> & { id: string; version: number }>('product.get-product-template.v1', { id: p.id })
    await expect(
      run('product.update-product.v1', { ...tpl, id: p.id, version: tpl.version, tracking: 'lot' })
    ).rejects.toThrow(/stok hareketi/)
    await expect(run('product.delete-product.v1', { id: p.id })).rejects.toThrow(/stok hareketi/)
  })

  it('tamamlanmış sevk iptal edilmez; iade belgesi asıl maliyetle stoka alır', async () => {
    const v = (await product('Defter')).variants[0]!.id
    await receive(v, '10', '7')
    const d = await transfer('delivery', [{ variantId: v, qty: '4' }])
    await run('stock.confirm-transfer.v1', { id: d.id })
    await run('stock.validate-transfer.v1', { id: d.id })
    await expect(run('stock.cancel-transfer.v1', { id: d.id })).rejects.toThrow(/iade belgesi/)
    const ret = await run<Transfer>('stock.return-transfer.v1', { id: d.id })
    expect(ret).toMatchObject({ type: 'return_in', status: 'draft' })
    await run('stock.confirm-transfer.v1', { id: ret.id })
    await run('stock.validate-transfer.v1', { id: ret.id })
    expect((await q<Move[]>('stock.list-moves.v1', { transferId: ret.id }))[0]!.value).toBe('28.00')
    expect((await q<Availability>('stock.get-availability.v1', { variantId: v })).onHand).toBe('10.000')
    await expect(run('stock.return-transfer.v1', { id: d.id })).rejects.toThrow(/kalmadı/)
  })

  it('ekranlar: formdan mal kabul açılır, satır eklenir, onaylanır ve lotla doğrulanır', async () => {
    const lotted = (await product('Süt', 'lot')).variants[0]!.id
    const plain = (await product('Peçete')).variants[0]!.id
    const client = harness.client()
    expect((await client.login(ADMIN.email, ADMIN.password)).status).toBe(303)
    for (const path of ['/stock/receipts', '/stock/deliveries', '/stock/internal', '/stock/returns', '/stock/quants', '/stock/moves', '/stock/receipts/new', '/stock/deliveries/new'])
      expect((await client.get(path)).status, path).toBe(200)
    const bad = await client.post('/stock/receipts', { type: 'receipt', warehouseId, scheduledDate: '2026-12-19', variantId: lotted, qty: '0' })
    expect(bad.status).toBe(422)
    const created = await client.post('/stock/receipts', { type: 'receipt', warehouseId, scheduledDate: '2026-12-19', variantId: lotted, qty: '12', unitCost: '30' })
    expect(created.status).toBe(303)
    const url = created.headers.get('location')!.replace(/\?.*$/, '')
    const id = url.split('/').pop()!
    expect((await client.post(`${url}/lines`, { variantId: plain, qty: '4', unitCost: '2,5' })).status).toBe(303)
    const draft = await q<Transfer>('stock.get-transfer.v1', { id })
    expect(draft.lines.map((l) => l.qtyDemand)).toEqual(['12.000', '4.000'])
    expect((await client.post(`${url}/confirm`, {})).status).toBe(303)
    const ready = await client.get(url)
    expect(ready.text).toContain('Doğrula')
    const [milk, napkin] = draft.lines
    const validated = await client.post(`${url}/validate`, {
      [`qty_${milk!.id}`]: '12',
      [`lots_${milk!.id}`]: 'L-01: 8: 2027-01-31, L-02: 4',
      [`qty_${napkin!.id}`]: '3',
    })
    expect(validated.status).toBe(303)
    const done = await q<Transfer>('stock.get-transfer.v1', { id })
    expect(done.status).toBe('done')
    expect(done.lines[0]!.lots).toEqual([
      { code: 'L-01', qty: '8.000' },
      { code: 'L-02', qty: '4.000' },
    ])
    expect((await client.get('/stock/quants')).text).toContain('L-01')
    expect((await client.get(`/stock/moves?transferId=${id}`)).text).toContain('SANAL/TEDARIKCI')
    expect((await client.get('/stock/receipts?status=ready')).text).toContain('MK-')
  })
})
