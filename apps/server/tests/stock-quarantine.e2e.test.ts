/** Stokun karantina komutları (ADR-0028): quality kurulu olmadan, sözleşmenin kendisi. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const TODAY = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })

describe('Stok karantinası', () => {
  let harness: HttpHarness
  let companyId: string
  let warehouseId: string
  let taxGroupId: string
  let next = 0
  const cmd = <T = { id: string }>(name: string, input: unknown, user?: string) => harness.dispatch<T>(name, input, companyId, user)
  const q = <T>(name: string, input: unknown) => harness.query<T>(name, input, companyId)
  const source = { type: 'quality.inspection', id: 'm-1', no: 'MUA-1' }
  const move = <T>(name: string, variantId: string, qty: string, lots?: Array<{ code: string; qty: string }>) =>
    cmd<T>(`stock.${name}.v1`, { source, warehouseId, date: TODAY, lines: [{ variantId, qty, ...(lots ? { lots } : {}) }] })
  const stock = async (variantId: string) => {
    const a = await q<{ onHand: string; available: string }>('stock.get-availability.v1', { variantId })
    return [Number(a.onHand), Number(a.available)]
  }
  const received = async (tracking: string, qty: string, lots?: Array<{ code: string; qty: string }>) => {
    const p = await cmd<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', { name: `Parça ${++next}`, type: 'stockable', uomCode: 'C62', taxGroupId, tracking })
    await cmd('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
    const variantId = p.variants[0]!.id
    const t = await cmd<{ id: string; lines: Array<{ id: string }> }>('stock.create-transfer.v1', { type: 'receipt', warehouseId, scheduledDate: TODAY, lines: [{ variantId, qty, unitCost: '4' }] })
    await cmd('stock.confirm-transfer.v1', { id: t.id })
    await cmd('stock.validate-transfer.v1', { id: t.id, lines: [{ lineId: t.lines[0]!.id, qtyDone: qty, ...(lots ? { lots } : {}) }] })
    return variantId
  }

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'stock'] })
    companyId = (await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', { company: { code: 'ACME', legalName: 'Acme' }, admin: { name: 'Yönetici', email: 'admin@acme.test', password: 'Yonetici-Parola-1' } })).companyId
    warehouseId = (await cmd('stock.create-warehouse.v1', { code: 'MRK', name: 'Merkez' })).id
    const vat = (await q<Array<{ id: string; type: string; isActive: boolean; scope: string }>>('base.list-taxes.v1', {})).find((t) => t.type === 'vat' && t.isActive && t.scope !== 'purchase')!
    taxGroupId = (await cmd('product.create-tax-group.v1', { code: 'KDV', name: 'KDV', saleTaxIds: [vat.id], purchaseTaxIds: [vat.id] })).id
  }, 120_000)
  afterAll(() => harness?.close())

  it('karantinadaki mal satılamaz; serbest kalınca bekleyen sevk hazır olur; elde olandan fazlası alınamaz', async () => {
    const v = await received('none', '10')
    await move('move-to-quarantine', v, '6')
    expect(await stock(v)).toEqual([10, 4])
    await expect(move('move-to-quarantine', v, '5')).rejects.toThrow('Negatif stok kapalı')
    const d = await cmd('stock.create-transfer.v1', { type: 'delivery', warehouseId, scheduledDate: TODAY, lines: [{ variantId: v, qty: '9' }] })
    await cmd('stock.confirm-transfer.v1', { id: d.id })
    const status = async () => (await q<{ status: string }>('stock.get-transfer.v1', { id: d.id })).status
    expect(await status()).toBe('waiting')
    expect((await move<{ transferNo: string }>('release-from-quarantine', v, '5')).transferNo).toMatch(/^TR-/)
    expect(await status()).toBe('ready')
    await expect(move('release-from-quarantine', v, '2')).rejects.toThrow('Negatif stok kapalı')
  })

  it('karantinaya alınıp serbest bırakılan kabul, kabul belgesinden iade edilir', async () => {
    const p = await cmd<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', { name: 'İadelik', type: 'stockable', uomCode: 'C62', taxGroupId, tracking: 'none' })
    await cmd('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
    const v = p.variants[0]!.id
    const t = await cmd<{ id: string; lines: Array<{ id: string }> }>('stock.create-transfer.v1', { type: 'receipt', warehouseId, scheduledDate: TODAY, lines: [{ variantId: v, qty: '5', unitCost: '4' }] })
    await cmd('stock.confirm-transfer.v1', { id: t.id })
    await cmd('stock.validate-transfer.v1', { id: t.id, lines: [{ lineId: t.lines[0]!.id, qtyDone: '5' }] })
    await move('move-to-quarantine', v, '5')
    await move('release-from-quarantine', v, '5')
    const back = await cmd<{ id: string; lines: Array<{ id: string }> }>('stock.return-transfer.v1', { id: t.id })
    await cmd('stock.confirm-transfer.v1', { id: back.id })
    await cmd('stock.validate-transfer.v1', { id: back.id, lines: [{ lineId: back.lines[0]!.id, qtyDone: '5' }] })
    expect(await stock(v)).toEqual([0, 0])
  })

  it('hurda karantinadaki lotu maliyetiyle düşer; olmayan lot ve fazla miktar reddedilir', async () => {
    const v = await received('lot', '5', [{ code: 'A', qty: '2' }, { code: 'B', qty: '3' }])
    await move('move-to-quarantine', v, '3', [{ code: 'B', qty: '3' }])
    await expect(move('scrap-from-quarantine', v, '1', [{ code: 'A', qty: '1' }])).rejects.toThrow('A lotundan')
    await expect(move('scrap-from-quarantine', v, '4')).rejects.toThrow('eksik 1')
    expect(await move('scrap-from-quarantine', v, '2')).toEqual({ value: '8.00' })
    expect(await stock(v)).toEqual([3, 2])
  })
})
