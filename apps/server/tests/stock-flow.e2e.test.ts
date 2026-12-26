/**
 * stock modülü · adımlı sevk ve kabul, barkod okutma, dönem kilidi, mobil sayım ve yeniden sipariş kuralları
 * (Modül Kitapçığı stock, iş kuralları 9 ve 12; ADR-0043).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CookieClient, startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const TODAY = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })

interface Transfer {
  id: string
  number: string
  type: string
  status: string
  stage: string
  steps: number
  originTransferId: string | null
  lines: Array<{ id: string; variantId: string; qtyDemand: string; qtyDone: string; qtyPicked: string; toLocationId: string }>
}
interface Validated {
  transfer: Transfer
  backorder: Transfer | null
}
interface Quant {
  variantId: string
  locationPath: string
  qty: string
  reservedQty: string
}
interface Location {
  id: string
  path: string
}
interface Pack {
  id: string
  number: string
  lines: Array<{ qty: string }>
}

describe('Stok · depo akışı', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let one: string
  let two: string
  let three: string
  const codes = new Map<string, string>()

  const run = <T = Transfer>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)
  const q = <T>(name: string, input: unknown = {}) => harness.query<T>(name, input, companyId)
  const warehouse = async (code: string, steps: number) =>
    (await run<{ id: string }>('stock.create-warehouse.v1', { code, name: `Depo ${code}`, deliverySteps: steps, receiptSteps: steps })).id
  const product = async (name: string, over: Record<string, unknown> = {}) => {
    const p = await run<{ id: string; version: number; variants: Array<{ id: string; code: string }> }>('product.create-product.v1', { name, type: 'stockable', uomCode: 'C62', ...over })
    await run('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
    codes.set(p.variants[0]!.id, p.variants[0]!.code)
    return p.variants[0]!.id
  }
  const codeOf = (variantId: string) => codes.get(variantId)!
  const shelf = (warehouseId: string, code: string, barcode?: string) =>
    run<Location>('stock.create-location.v1', { warehouseId, code, name: `Raf ${code}`, usage: 'internal', ...(barcode ? { barcode } : {}) })
  const order = async (type: string, warehouseId: string, lines: unknown[], extra: Record<string, unknown> = {}) => {
    const t = await run('stock.create-transfer.v1', { type, warehouseId, scheduledDate: TODAY, lines, ...extra })
    return run('stock.confirm-transfer.v1', { id: t.id })
  }
  const show = (id: string) => q<Transfer>('stock.get-transfer.v1', { id })
  /** Malı kabul eder; adımlı depoda yerleştirme emirlerini de bitirir. */
  const stockUp = async (warehouseId: string, variantId: string, qty: string, toLocationId?: string) => {
    const r = await order('receipt', warehouseId, [{ variantId, qty, unitCost: '10', ...(toLocationId ? { toLocationId } : {}) }])
    await run('stock.validate-transfer.v1', { id: r.id })
    for (;;) {
      const [job] = (await q<{ putaway: Array<{ id: string }> }>('stock.get-warehouse-work.v1', { warehouseId })).putaway
      if (!job) return
      await run('stock.validate-transfer.v1', { id: job.id })
    }
  }
  const quants = async (variantId: string) =>
    Object.fromEntries((await q<Quant[]>('stock.list-quants.v1', { variantId })).filter((x) => Number(x.qty) !== 0).map((x) => [x.locationPath, `${Number(x.qty)}/${Number(x.reservedQty)}`]))
  const settings = async (patch: Record<string, unknown>) => run('stock.update-settings.v1', { ...(await q<Record<string, unknown>>('stock.get-settings.v1')), ...patch })

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'product', 'stock'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    one = await warehouse('BIR', 1)
    two = await warehouse('IKI', 2)
    three = await warehouse('UC', 3)
    web = new CookieClient(harness.baseUrl)
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
  }, 90_000)
  afterAll(async () => {
    await harness?.close()
  })

  it('iki adımlı sevk: toplanmadan sevk edilmez; toplanan miktar çıkar, bulunamayan için yeni emir açılır', async () => {
    const v = await product('Kalem')
    const raf = await shelf(two, 'A1')
    await stockUp(two, v, '10', raf.id)
    expect(await quants(v)).toEqual({ 'IKI/A1': '10/0' })
    const d = await order('delivery', two, [{ variantId: v, qty: '10' }])
    expect(d).toMatchObject({ status: 'ready', steps: 2, stage: '' })
    await expect(run('stock.validate-transfer.v1', { id: d.id })).rejects.toThrow(/henüz toplanmadı/)
    const work = await q<{ pick: Array<{ transferNo: string; locationPath: string; qty: string }> }>('stock.get-warehouse-work.v1', { warehouseId: two })
    expect(work.pick).toMatchObject([{ transferNo: d.number, locationPath: 'IKI/A1', qty: '10.000' }])

    const picked = await run('stock.pick-transfer.v1', { id: d.id, lines: [{ lineId: d.lines[0]!.id, qtyDone: '7' }] })
    expect(picked).toMatchObject({ status: 'ready', stage: 'picked', lines: [{ qtyPicked: '7.000' }] })
    expect(await quants(v)).toEqual({ 'IKI/A1': '3/0', 'IKI/SEVK': '7/7' })
    await expect(run('stock.pick-transfer.v1', { id: d.id })).rejects.toThrow(/zaten toplandı/)

    const r = await run<Validated>('stock.validate-transfer.v1', { id: d.id })
    expect(r.transfer).toMatchObject({ status: 'done', lines: [{ qtyDone: '7.000' }] })
    expect(r.backorder).toMatchObject({ stage: '', steps: 2, lines: [{ qtyDemand: '3.000' }] })
    expect((await quants(v))['IKI/SEVK']).toBeUndefined()
  })

  it('toplama geri alınınca ve toplanmış sevk iptal edilince mal geldiği rafa döner', async () => {
    const v = await product('Defter')
    const [a, b] = [await shelf(two, 'B1'), await shelf(two, 'B2')]
    await stockUp(two, v, '4', a.id)
    await stockUp(two, v, '6', b.id)
    const d = await order('delivery', two, [{ variantId: v, qty: '10' }])
    await run('stock.pick-transfer.v1', { id: d.id })
    expect(await quants(v)).toEqual({ 'IKI/SEVK': '10/10' })
    expect(await run('stock.undo-pick.v1', { id: d.id })).toMatchObject({ status: 'ready', stage: '', lines: [{ qtyPicked: '0.000' }] })
    expect(await quants(v)).toEqual({ 'IKI/B1': '4/4', 'IKI/B2': '6/6' })
    await run('stock.pick-transfer.v1', { id: d.id })
    expect(await run('stock.cancel-transfer.v1', { id: d.id })).toMatchObject({ status: 'cancelled' })
    expect(await quants(v)).toEqual({ 'IKI/B1': '4/0', 'IKI/B2': '6/0' })
  })

  it('üç adımlı sevk: tamamı kolilenmeden sevk edilmez; koli bozulunca paketlemeye döner', async () => {
    const v = await product('Silgi')
    await stockUp(three, v, '10')
    const d = await order('delivery', three, [{ variantId: v, qty: '10' }])
    await run('stock.pick-transfer.v1', { id: d.id })
    const lineId = d.lines[0]!.id
    const first = await run<Pack>('stock.add-package.v1', { transferId: d.id, lines: [{ lineId, qty: '6' }], weight: '1,5' })
    expect(first.number).toMatch(/^KL-/)
    await expect(run('stock.validate-transfer.v1', { id: d.id })).rejects.toThrow()
    await expect(run('stock.add-package.v1', { transferId: d.id, lines: [{ lineId, qty: '5' }] })).rejects.toThrow(/Geçersiz girdi/)
    const second = await run<Pack>('stock.add-package.v1', { transferId: d.id })
    expect(second.lines).toMatchObject([{ qty: '4.000' }])
    expect((await show(d.id)).stage).toBe('packed')
    await run('stock.remove-package.v1', { id: second.id })
    expect((await show(d.id)).stage).toBe('picked')

    // Ekrandan: koli kapat, sevk et.
    await web.get(`/stock/transfers/${d.id}`)
    expect((await web.post(`/stock/transfers/${d.id}/packages`, { [`pack_${lineId}`]: '4' })).status).toBe(303)
    const packed = await web.get(`/stock/transfers/${d.id}`)
    expect(packed.text).toContain('Sevk et')
    expect(packed.text).toContain('Koliyi boz')
    expect((await web.post(`/stock/transfers/${d.id}/validate`)).status).toBe(303)
    expect(await show(d.id)).toMatchObject({ status: 'done', lines: [{ qtyDone: '10.000' }] })
  })

  it('adımlı kabul: mal kabul alanına girer, kontrol ve yerleştirme emriyle seçilen rafa konur', async () => {
    const v = await product('Cetvel')
    const raf = await shelf(three, 'C1')
    const r = await order('receipt', three, [{ variantId: v, qty: '8', unitCost: '5' }])
    expect((await run<Validated>('stock.validate-transfer.v1', { id: r.id })).transfer.status).toBe('done')
    expect(await quants(v)).toEqual({ 'UC/KABUL': '8/8' })
    const jobs = async () => (await q<{ putaway: Array<{ id: string; stage: string; originNo: string }> }>('stock.get-warehouse-work.v1', { warehouseId: three })).putaway.filter((j) => j.originNo === r.number)
    const [inspect] = await jobs()
    expect(inspect).toMatchObject({ stage: 'inspect' })
    // Yerleştirilmeyen mal başka sevke ayrılmaz.
    expect((await order('delivery', three, [{ variantId: v, qty: '8' }])).status).toBe('waiting')
    await run('stock.validate-transfer.v1', { id: inspect!.id })
    expect(await quants(v)).toEqual({ 'UC/KONTROL': '8/8' })
    const [putaway] = await jobs()
    expect(putaway).toMatchObject({ stage: 'putaway' })
    const doc = await show(putaway!.id)
    expect(doc.originTransferId).toBe(r.id)
    const lineId = doc.lines[0]!.id
    const screen = await web.get(`/stock/transfers/${doc.id}`)
    expect(screen.text).toContain('Mal kabulü aç')
    expect(screen.text).toContain(`name="to_${lineId}"`)
    expect((await web.post(`/stock/transfers/${doc.id}/validate`, { [`qty_${lineId}`]: '8', [`to_${lineId}`]: raf.id })).status).toBe(303)
    // Rafa giren mal bekleyen sevke ayrılır.
    expect(await quants(v)).toEqual({ 'UC/C1': '8/8' })
  })

  it('barkod zorunluyken okutulmayan ya da başka ürünün barkodu okutulan satır doğrulanmaz', async () => {
    const v = await product('Boya')
    const own = codeOf(v)
    const otherCode = codeOf(await product('Fırça'))
    const raf = await shelf(one, 'D1', 'RAF-D1')
    await stockUp(one, v, '5')
    await settings({ barcodeRequired: true })
    try {
      const d = await order('delivery', one, [{ variantId: v, qty: '5' }])
      const line = d.lines[0]!
      await expect(run('stock.validate-transfer.v1', { id: d.id })).rejects.toThrow(/Barkod okutma zorunlu/)
      await expect(run('stock.validate-transfer.v1', { id: d.id, lines: [{ lineId: line.id, qtyDone: '5', barcode: otherCode }] })).rejects.toThrow(/tanımlı değil/)

      const scan = async (c: string) => {
        const res = await web.get(`/stock/transfers/${d.id}/scan?code=${encodeURIComponent(c)}`)
        return { status: res.status, body: JSON.parse(res.text) as Record<string, unknown> }
      }
      expect(await scan(own)).toMatchObject({ status: 200, body: { kind: 'product', variantId: v, transferLines: [{ lineId: line.id, qty: '1.000' }] } })
      expect(await scan('RAF-D1')).toMatchObject({ status: 200, body: { kind: 'location', locationId: raf.id } })
      expect((await scan(otherCode)).status).toBe(422)
      expect((await scan('YOK-1')).status).toBe(404)

      const refused = await web.post(`/stock/transfers/${d.id}/validate`, { [`qty_${line.id}`]: '5' })
      expect(refused.status).toBe(422)
      expect(refused.text).toContain('barkod okutulmadı')
      expect((await web.post(`/stock/transfers/${d.id}/validate`, { [`qty_${line.id}`]: '5', [`scan_${line.id}`]: own })).status).toBe(303)
    } finally {
      await settings({ barcodeRequired: false })
    }
  })

  it('mobil sayım: raf ve ürün okutulur, beklenen miktar gösterilmez, her okutma bir sayılabilir', async () => {
    const v = await product('Zımba')
    const code = codeOf(v)
    const raf = await shelf(one, 'E1', 'RAF-E1')
    await stockUp(one, v, '137', raf.id)
    const c = await run<{ id: string }>('stock.create-count.v1', { warehouseId: one, type: 'cycle', locationId: raf.id, countDate: TODAY, freeze: false })
    await run('stock.start-count.v1', { id: c.id })
    const url = `/stock/counts/${c.id}/mobile`
    await web.get(url)
    expect((await web.post(`${url}/scan`, { code })).text).toContain('Önce saydığınız rafın barkodunu okutun')
    const at = (await web.post(`${url}/scan`, { code: 'RAF-E1' })).headers.get('location')!
    expect(at).toContain(`locationId=${raf.id}`)
    const list = await web.get(at)
    expect(list.text).toContain('sayılmadı')
    expect(list.text).not.toContain('137')
    const asked = (await web.post(`${url}/scan`, { code, locationId: raf.id })).headers.get('location')!
    expect((await web.get(asked)).text).toContain('name="qty"')
    expect((await web.post(url, { locationId: raf.id, variantId: v, qty: '130' })).status).toBe(303)
    for (let i = 0; i < 2; i++) expect((await web.post(`${url}/scan`, { code, locationId: raf.id, each: '1' })).status).toBe(303)
    const done = await q<{ lines: Array<{ qtyCounted: string; difference: string }> }>('stock.get-count.v1', { id: c.id })
    expect(done.lines).toMatchObject([{ qtyCounted: '132.000', difference: '-5.000' }])
    await run('stock.cancel-count.v1', { id: c.id })
  })

  it('dönem kilidi: kilitli aya hareket yazılamaz; bitmemiş ay kilitlenmez, yalnızca son kilit açılır', async () => {
    const v = await product('Ataş')
    const year = Number(TODAY.slice(0, 4))
    const [older, newer] = [`${year - 1}-01`, `${year - 1}-02`]
    await expect(run('stock.lock-period.v1', { period: TODAY.slice(0, 7) })).rejects.toThrow(/Geçersiz girdi/)
    await run('stock.lock-period.v1', { period: older })
    await web.get('/stock/period-locks')
    expect((await web.post('/stock/period-locks', { period: newer })).status).toBe(303)
    const r = await order('receipt', one, [{ variantId: v, qty: '1', unitCost: '1' }])
    await expect(run('stock.validate-transfer.v1', { id: r.id, date: `${newer}-10` })).rejects.toThrow(/kilitli/)
    await expect(run('stock.unlock-period.v1', { period: older })).rejects.toThrow(/açılamaz/)
    expect((await web.post('/stock/period-locks/unlock', { period: newer })).status).toBe(303)
    await run('stock.unlock-period.v1', { period: older })
    await run('stock.validate-transfer.v1', { id: r.id, date: `${newer}-10` })
  })

  it('yeniden sipariş kuralı: en az miktarın altına inince en çok miktara tamamlayan öneri çıkar', async () => {
    const v = await product('Bant')
    await stockUp(one, v, '12')
    const rule = await run<{ id: string }>('stock.create-reorder-rule.v1', { variantId: v, warehouseId: one, minQty: '10', maxQty: '50', multipleQty: '6', route: 'buy' })
    await expect(run('stock.create-reorder-rule.v1', { variantId: v, warehouseId: two, minQty: '10', maxQty: '5', route: 'buy' })).rejects.toThrow(/Geçersiz girdi/)
    const row = async () => (await q<Array<{ ruleId: string; projected: string; suggested: string }>>('stock.list-replenishment.v1')).find((x) => x.ruleId === rule.id)
    expect(await row()).toMatchObject({ projected: '12.000', suggested: '0.000' })
    await order('delivery', one, [{ variantId: v, qty: '5' }])
    // 50 − 7 = 43; altının katı olarak 48.
    expect(await row()).toMatchObject({ projected: '7.000', suggested: '48.000' })
    const screen = await web.get('/stock/replenishment')
    expect(screen.text).toContain('48.000')
    expect((await web.post('/stock/replenishment', { 'ruleIds[]': rule.id })).headers.get('location')).toContain('sent=1')
  })

  it('depo işleri ekranı dört sekmeyi de açar', async () => {
    for (const tab of ['pick', 'pack', 'ship', 'putaway']) expect((await web.get(`/stock/work?tab=${tab}`)).status).toBe(200)
  })
})
