/**
 * stock modülü, birinci dilim (Modül Kitapçığı stock): depo, lokasyon ağacı, sanal lokasyonlar
 * ve stok ayarları. İskelet `atlas module:new stock` ve `atlas make:entity` ile üretildi.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Warehouse {
  id: string
  code: string
  name: string
  stockLocationId: string
  locationCount: number
  version: number
}
interface Location {
  id: string
  path: string
  usage: string
  isSystem: boolean
  warehouseId: string | null
  version: number
}

describe('Stok yönetimi · kurulum', () => {
  let harness: HttpHarness
  let companyId: string
  let main: Warehouse

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'product', 'stock'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
  }, 60_000)

  afterAll(async () => {
    await harness?.close()
  })

  const run = <T>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)
  const q = <T>(name: string, input: unknown) => harness.query<T>(name, input, companyId)

  it('depo açılınca ana iç lokasyonu ve şirketin sanal lokasyonları açılır', async () => {
    main = await run<Warehouse>('stock.create-warehouse.v1', { code: 'mrk', name: 'Merkez depo' })
    expect(main.code).toBe('MRK')
    expect(main.locationCount).toBe(1)
    const all = await q<Location[]>('stock.list-locations.v1', {})
    expect(all.find((l) => l.id === main.stockLocationId)).toMatchObject({ path: 'MRK', usage: 'internal', isSystem: true })
    const virtual = all.filter((l) => l.warehouseId === null).map((l) => l.usage)
    expect(virtual).toEqual(
      expect.arrayContaining(['supplier', 'customer', 'production', 'scrap', 'inventory_loss', 'transit'])
    )
    // İkinci depo sanal lokasyonları çoğaltmaz.
    await run('stock.create-warehouse.v1', { code: 'IST', name: 'İstanbul mağaza', type: 'store' })
    const again = await q<Location[]>('stock.list-locations.v1', { usages: ['customer'] })
    expect(again).toHaveLength(1)
  })

  it('aynı depo kodu ve iki adımlı akış reddedilir; depo kodu değişmez', async () => {
    await expect(run('stock.create-warehouse.v1', { code: 'MRK', name: 'Kopya' })).rejects.toThrow(/Geçersiz girdi/)
    await expect(
      run('stock.create-warehouse.v1', { code: 'ANK', name: 'Ankara', deliverySteps: 2 })
    ).rejects.toThrow(/Geçersiz girdi/)
    await expect(
      run('stock.update-warehouse.v1', { id: main.id, version: main.version, code: 'MRK2', name: 'Merkez' })
    ).rejects.toThrow(/Geçersiz girdi/)
  })

  it('lokasyon ağacı yol olarak kurulur; döngü, başka depoya taşıma ve çift barkod reddedilir', async () => {
    const rafA = await run<Location>('stock.create-location.v1', {
      warehouseId: main.id,
      code: 'A',
      name: 'Raf A',
      usage: 'internal',
    })
    expect(rafA.path).toBe('MRK/A')
    const goz = await run<Location>('stock.create-location.v1', {
      warehouseId: main.id,
      parentId: rafA.id,
      code: '01',
      name: 'A-01 gözü',
      usage: 'internal',
      barcode: 'LOC-A01',
    })
    expect(goz.path).toBe('MRK/A/01')
    await expect(
      run('stock.update-location.v1', { ...rafA, warehouseId: main.id, parentId: goz.id, code: 'A', name: 'Raf A', usage: 'internal' })
    ).rejects.toThrow(/Geçersiz girdi/)
    await expect(
      run('stock.create-location.v1', { warehouseId: main.id, code: 'B', name: 'Raf B', usage: 'internal', barcode: 'LOC-A01' })
    ).rejects.toThrow(/Geçersiz girdi/)
    const ist = (await q<Warehouse[]>('stock.list-warehouses.v1', {})).find((w) => w.code === 'IST')!
    await expect(
      run('stock.create-location.v1', { warehouseId: main.id, parentId: ist.stockLocationId, code: 'X', name: 'X', usage: 'internal' })
    ).rejects.toThrow(/Geçersiz girdi/)
    // Alt lokasyonu olan lokasyon ve sistem lokasyonu silinmez; depo da lokasyonu varken silinmez.
    await expect(run('stock.delete-location.v1', { id: rafA.id })).rejects.toThrow(/Alt lokasyonu olan/)
    await expect(run('stock.delete-location.v1', { id: main.stockLocationId })).rejects.toThrow(/Sistem lokasyonu/)
    await expect(run('stock.delete-warehouse.v1', { id: main.id })).rejects.toThrow(/Lokasyonu olan depo/)
    await run('stock.delete-location.v1', { id: goz.id })
  })

  it('stok ayarları: varsayılan negatif stok kapalı; LIFO seçilemez', async () => {
    const s = await q<{ negativeStock: boolean; defaultCostMethod: string; version: number }>('stock.get-settings.v1', {})
    expect(s).toMatchObject({ negativeStock: false, defaultCostMethod: 'average', version: 0 })
    await expect(run('stock.update-settings.v1', { ...s, defaultCostMethod: 'lifo' })).rejects.toThrow(/Geçersiz girdi/)
    const saved = await run<{ negativeStock: boolean; version: number }>('stock.update-settings.v1', {
      ...s,
      negativeStock: true,
      costBasis: 'company',
      autoReserve: 'on_delivery',
      deliverySteps: 1,
      receiptSteps: 1,
    })
    expect(saved).toMatchObject({ negativeStock: true, version: 1 })
  })

  it('FIFO: 100 × 10,00 ve 100 × 12,00 sonrası 50 çıkış en eski katmandan 500,00 değerlenir (kabul 1)', async () => {
    const s = await q<Record<string, unknown>>('stock.get-settings.v1', {})
    await run('stock.update-settings.v1', { ...s, defaultCostMethod: 'fifo', negativeStock: false })
    const p = await run<{ variants: Array<{ id: string }> }>('product.create-product.v1', { name: 'Cıvata', type: 'stockable', uomCode: 'C62' })
    const variantId = p.variants[0]!.id
    for (const unitCost of ['10', '12']) {
      const t = await run<{ id: string }>('stock.create-transfer.v1', { type: 'receipt', warehouseId: main.id, scheduledDate: '2026-12-19', lines: [{ variantId, qty: '100', unitCost }] })
      await run('stock.confirm-transfer.v1', { id: t.id })
      await run('stock.validate-transfer.v1', { id: t.id })
    }
    const d = await run<{ id: string }>('stock.create-transfer.v1', { type: 'delivery', warehouseId: main.id, scheduledDate: '2026-12-19', lines: [{ variantId, qty: '50' }] })
    await run('stock.confirm-transfer.v1', { id: d.id })
    await run('stock.validate-transfer.v1', { id: d.id })
    const moves = await q<Array<{ value: string; unitCost: string }>>('stock.list-moves.v1', { transferId: d.id })
    expect(moves[0]).toMatchObject({ value: '500.00', unitCost: '10.0000' })
  })

  it('ekranlar açılır ve formdan depo ile lokasyon açılır', async () => {
    const client = harness.client()
    expect((await client.login(ADMIN.email, ADMIN.password)).status).toBe(303)
    expect((await client.get('/stock/workspace')).status).toBe(200)
    const list = await client.get('/stock/warehouses')
    expect(list.text).toContain('Merkez depo')
    expect((await client.get(`/stock/warehouses/${main.id}`)).text).toContain('Lokasyon')
    expect((await client.get('/stock/locations')).text).toContain('SANAL/MUSTERI')
    expect((await client.get('/stock/settings')).text).toContain('Negatif stoka izin ver')
    await client.get('/stock/warehouses/new')
    const created = await client.post('/stock/warehouses', { code: 'IZM', name: 'İzmir', type: 'main', deliverySteps: '1', receiptSteps: '1', isActive: 'true' })
    expect(created.status).toBe(303)
    const izm = (await q<Warehouse[]>('stock.list-warehouses.v1', {})).find((w) => w.code === 'IZM')!
    await client.get('/stock/locations/new')
    const loc = await client.post('/stock/locations', { parentId: izm.stockLocationId, code: 'K1', name: 'Karantina', usage: 'quarantine', isActive: 'true' })
    expect(loc.status).toBe(303)
    const bad = await client.post('/stock/locations', { code: 'K2', name: 'Üstsüz', usage: 'internal' })
    expect(bad.status).toBe(422)
    expect((await client.get(`/stock/locations?warehouseId=${izm.id}`)).text).toContain('IZM/K1')
  })
})
