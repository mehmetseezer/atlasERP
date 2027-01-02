/** stock modülü · gerçek depo işi (ADR-0079): yoldaki mal, fire fişi, stok kartı, raf düzeni, toplu toplama, yeniden sayım. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CookieClient, startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })
const TODAY = day(0)

interface Transfer {
  id: string
  number: string
  status: string
  stage: string
  steps: number
  warehouseId: string
  partnerId: string | null
  documentNo: string
  version: number
  source: { type: string; id: string } | null
  followUps: Array<{ id: string; status: string; stage: string }>
  lines: Array<{ id: string; variantId: string; qtyDemand: string; qtyDone: string }>
}
interface Validated {
  transfer: Transfer
  backorder: Transfer | null
}
interface Adjustment {
  id: string
  number: string
  status: string
  value: string
  returnNote: string
  lines: Array<{ id: string }>
}
interface Summary {
  variantId: string
  onHand: string
  available: string
  inTransit: string
  state: string
}

describe('Stok · gerçek depo işleri', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let main: { id: string; stockLocationId: string }
  let store: { id: string; stockLocationId: string }
  let supplier: string
  let clerk: string

  const run = <T = Transfer>(name: string, input: unknown, as?: string) => harness.dispatch<T>(`stock.${name}.v1`, input, companyId, as)
  const q = <T = Transfer>(name: string, input: unknown = {}) => harness.query<T>(`stock.${name}.v1`, input, companyId)
  const product = async (name: string, over: Record<string, unknown> = {}) => {
    const p = await harness.dispatch<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', { name, type: 'stockable', uomCode: 'C62', ...over }, companyId)
    await harness.dispatch('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' }, companyId)
    return p.variants[0]!.id
  }
  const order = async (type: string, warehouseId: string, variantId: string, qty: string, extra: Record<string, unknown> = {}, line: Record<string, unknown> = {}) => {
    const t = await run('create-transfer', { type, warehouseId, scheduledDate: TODAY, lines: [{ variantId, qty, ...line }], ...extra })
    return run('confirm-transfer', { id: t.id })
  }
  const stockUp = async (variantId: string, qty: string, lot?: { code: string; expiryDate: string }) => {
    const r = await order('receipt', main.id, variantId, qty, {}, { unitCost: '10' })
    await run('validate-transfer', { id: r.id, lines: [{ lineId: r.lines[0]!.id, qtyDone: qty, ...(lot ? { lots: [{ ...lot, qty }] } : {}) }] })
  }
  /** Merkezden mağazaya yola çıkarır; karşı deponun emrini döner */
  const send = async (variantId: string, qty: string) => {
    const t = await order('internal', main.id, variantId, qty, { toLocationId: store.stockLocationId })
    await run<Validated>('validate-transfer', { id: t.id })
    const sent = await q('get-transfer', { id: t.id })
    return { sent, arrival: await q('get-transfer', { id: sent.followUps[0]!.id }) }
  }
  const at = async (variantId: string, warehouseId?: string) => {
    const [s] = await q<Summary[]>('list-stock-summary', { variantId, ...(warehouseId ? { warehouseId } : {}) })
    return s ? { onHand: Number(s.onHand), available: Number(s.available), inTransit: Number(s.inTransit) } : undefined
  }
  const settings = async (patch: Record<string, unknown>) => run('update-settings', { ...(await q<Record<string, unknown>>('get-settings')), ...patch })

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'stock'] })
    companyId = (
      await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', { company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' }, admin: { name: 'Sistem Yöneticisi', ...ADMIN } })
    ).companyId
    const warehouse = (code: string, name: string) => run<{ id: string; stockLocationId: string }>('create-warehouse', { code, name })
    main = await warehouse('MRK', 'Merkez')
    store = await warehouse('MGZ', 'Mağaza')
    supplier = (await harness.dispatch<{ id: string }>('contacts.create-partner.v1', { kind: 'company', name: 'Nordwind GmbH', countryCode: 'DE', foreignTaxId: 'DE100000001', roles: ['supplier'] }, companyId)).id
    const role = await harness.dispatch<{ id: string }>('base.create-role.v1', { name: 'Depocu', permissions: ['stock.move.read', 'stock.transfer.read', 'stock.adjustment.read', 'stock.adjustment.create', 'product.product.read'] }, companyId)
    clerk = (await harness.dispatch<{ id: string }>('base.create-user.v1', { name: 'Depo Görevlisi', email: 'depo@acme.test', password: 'Sevkiyat-Kulesi-7' }, companyId)).id
    await harness.dispatch('base.set-user-roles.v1', { userId: clerk, roleIds: [role.id] }, companyId)
    web = new CookieClient(harness.baseUrl)
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
  }, 90_000)
  afterAll(async () => {
    await harness?.close()
  })

  it('depolar arası transfer: mal yoldayken satılamaz, kısmi teslimde kalan yolda görünür', async () => {
    const v = await product('Lamba')
    await stockUp(v, '10')
    const { sent, arrival } = await send(v, '6')
    expect(sent).toMatchObject({ status: 'done', steps: 2 })
    expect(arrival).toMatchObject({ status: 'ready', stage: 'transit', warehouseId: store.id })
    expect(await at(v, main.id)).toEqual({ onHand: 4, available: 4, inTransit: 0 })
    expect(await at(v, store.id)).toEqual({ onHand: 0, available: 0, inTransit: 6 })
    await expect(run('cancel-transfer', { id: arrival.id })).rejects.toThrow(/yoldaki maldır/)
    await expect(run('return-transfer', { id: sent.id })).rejects.toThrow(/henüz yolda/)
    expect((await web.get(`/stock/transfers/${arrival.id}`)).text).toContain('Teslim al')

    const { backorder } = await run<Validated>('validate-transfer', { id: arrival.id, lines: [{ lineId: arrival.lines[0]!.id, qtyDone: '4' }] })
    expect(backorder).toMatchObject({ status: 'ready', stage: 'transit' })
    expect(await at(v, store.id)).toEqual({ onHand: 4, available: 4, inTransit: 2 })

    // Gelmeyen mal gönderen depoya geri yazılır.
    expect((await web.post(`/stock/transfers/${backorder!.id}/return-transit`)).status).toBe(303)
    expect(await at(v, store.id)).toEqual({ onHand: 4, available: 4, inTransit: 0 })
    expect(await at(v, main.id)).toEqual({ onHand: 6, available: 6, inTransit: 0 })
  })

  it('yolda kaybolan mal stoktan düşer; ayar kapalıysa transfer tek adımdır', async () => {
    const v = await product('Sandalye')
    await stockUp(v, '10')
    const { arrival } = await send(v, '3')
    expect((await web.post(`/stock/transfers/${arrival.id}/write-off`)).status).toBe(303)
    expect(await at(v)).toEqual({ onHand: 7, available: 7, inTransit: 0 })
    await expect(run('write-off-transit', { id: arrival.id })).rejects.toThrow(/yolda bekleyen/)
    await settings({ transitReceipt: false })
    const t = await order('internal', main.id, v, '2', { toLocationId: store.stockLocationId })
    await run('validate-transfer', { id: t.id })
    expect(await at(v, store.id)).toEqual({ onHand: 2, available: 2, inTransit: 0 })
    await settings({ transitReceipt: true })
  })

  it('malı eksik sevk başka depodan ister; gelen mal o sevke ayrılır', async () => {
    const v = await product('Organizer')
    await stockUp(v, '20')
    const d = await order('delivery', store.id, v, '5')
    expect(d.status).toBe('waiting')
    const page = (await web.get(`/stock/transfers/${d.id}`)).text
    expect(page).toContain('5 eksik')
    expect(page).toContain('Merkez deposunda var')
    const res = await web.post(`/stock/transfers/${d.id}/request`, { warehouseId: main.id })
    expect(res.status).toBe(303)
    const asked = await q('get-transfer', { id: /transfers\/([^?]+)/.exec(res.headers.get('location')!)![1]! })
    expect(asked).toMatchObject({ status: 'draft', warehouseId: main.id, source: { type: 'stock.transfer', id: d.id } })
    expect(asked.lines[0]!.qtyDemand).toBe('5.000')
    expect((await web.get(`/stock/transfers/${d.id}`)).text).toContain('Başka depodan mal istendi')
    await run('confirm-transfer', { id: asked.id })
    await run('validate-transfer', { id: asked.id })
    expect((await web.get(`/stock/transfers/${d.id}`)).text).toContain('Başka depodan istenen mal yolda')
    await run('validate-transfer', { id: (await q('get-transfer', { id: asked.id })).followUps[0]!.id })
    expect((await q('get-transfer', { id: d.id })).status).toBe('ready')
  })

  it('mal kabulde irsaliye numarası tutulur; aynı numara ikinci kez girilirse uyarılır', async () => {
    const v = await product('Keson')
    const receive = async () => {
      const t = await order('receipt', main.id, v, '2', { partnerId: supplier }, { unitCost: '5' })
      const res = await web.post(`/stock/transfers/${t.id}/validate`, { [`qty_${t.lines[0]!.id}`]: '2', documentNo: 'IRS-77', documentDate: TODAY })
      expect(res.status).toBe(303)
      return q('get-transfer', { id: t.id })
    }
    const first = await receive()
    expect(first).toMatchObject({ status: 'done', documentNo: 'IRS-77', partnerId: supplier })
    expect((await web.get(`/stock/transfers/${first.id}`)).text).not.toContain('daha önce girilmiş')
    const second = await receive()
    expect((await web.get(`/stock/transfers/${second.id}`)).text).toContain('daha önce girilmiş')
    expect((await web.post(`/stock/transfers/${second.id}/document`, { version: String(second.version), documentNo: 'IRS-78', documentDate: '' })).status).toBe(303)
    expect((await q('get-transfer', { id: second.id })).documentNo).toBe('IRS-78')
    expect((await web.get('/stock/receipts?qf=partnerId&q=nord')).text).toContain(second.number)
    expect((await web.get('/stock/receipts?qf=partnerId&q=yok')).text).not.toContain(second.number)
  })

  it('taslak düzenlenince cari ve satır miktarı korunur', async () => {
    const v = await product('Cetvel')
    const t = await run('create-transfer', { type: 'receipt', warehouseId: main.id, partnerId: supplier, scheduledDate: TODAY, lines: [{ variantId: v, qty: '3' }] })
    expect((await web.post(`/stock/transfers/${t.id}`, { version: '1', partnerId: supplier, scheduledDate: TODAY, [`line_qty_${t.lines[0]!.id}`]: '7,5' })).status).toBe(303)
    const saved = await q('get-transfer', { id: t.id })
    expect(saved.partnerId).toBe(supplier)
    expect(saved.lines[0]!.qtyDemand).toBe('7.500')
  })

  it('fire fişi: gönderilince mal ayrılır, sevk yeniden mal arar; onayda değeriyle düşer', async () => {
    const v = await product('Vazo')
    await stockUp(v, '10')
    const d = await order('delivery', main.id, v, '8')
    expect(d.status).toBe('ready')
    const a = await run<Adjustment>('create-adjustment', { warehouseId: main.id, reason: 'damaged', date: TODAY, notes: 'Raftan düştü', lines: [{ variantId: v, locationId: main.stockLocationId, qty: '4' }] }, clerk)
    await expect(run('submit-adjustment', { id: (await run<Adjustment>('create-adjustment', { warehouseId: main.id, reason: 'damaged', date: TODAY, lines: [{ variantId: v, locationId: main.stockLocationId, qty: '11' }] })).id })).rejects.toThrow()
    await run('submit-adjustment', { id: a.id }, clerk)
    expect((await q('get-transfer', { id: d.id })).status).toBe('waiting')
    await expect(run('approve-adjustment', { id: a.id }, clerk)).rejects.toThrow()

    expect((await web.post(`/stock/adjustments/${a.id}/return`, { note: 'Fotoğraf ekleyin' })).status).toBe(303)
    expect(await q<Adjustment>('get-adjustment', { id: a.id })).toMatchObject({ status: 'draft', returnNote: 'Fotoğraf ekleyin' })
    expect((await q('get-transfer', { id: d.id })).status).toBe('ready')

    await run('submit-adjustment', { id: a.id }, clerk)
    expect((await web.get('/stock/workspace')).text).toContain(a.number)
    expect((await web.post(`/stock/adjustments/${a.id}/approve`)).status).toBe(303)
    expect(await q<Adjustment>('get-adjustment', { id: a.id })).toMatchObject({ status: 'done', value: '40.00' })
    expect((await at(v))!.onHand).toBe(6)
    await expect(run('cancel-adjustment', { id: a.id })).rejects.toThrow()
  })

  it('tutarı aşan fişi açan kişi onaylayamaz; bulunan mal stoka girer', async () => {
    const v = await product('Saat')
    await stockUp(v, '10')
    await settings({ adjustmentLimit: '50' })
    const draft = (qty: string, reason = 'lost') => run<Adjustment>('create-adjustment', { warehouseId: main.id, reason, date: TODAY, lines: [{ variantId: v, locationId: main.stockLocationId, qty }] })
    // Fişi ekrandan yönetici açar; kendi fişini onaylamayı dener.
    const opened = await web.post('/stock/adjustments', { warehouseId: main.id, reason: 'lost', date: TODAY, notes: '', quant: `${v}|${main.stockLocationId}||`, qty: '6' })
    const big = { id: opened.headers.get('location')!.split('/').pop()! }
    expect((await web.post(`/stock/adjustments/${big.id}/submit`)).status).toBe(303)
    const refused = await web.post(`/stock/adjustments/${big.id}/approve`)
    expect(refused.status).not.toBe(303)
    expect(refused.text).toContain('onaylayamaz')
    await run('cancel-adjustment', { id: big.id })
    const small = await draft('5')
    await run('submit-adjustment', { id: small.id })
    await run('approve-adjustment', { id: small.id })
    await settings({ adjustmentLimit: '' })
    const found = await draft('1', 'found')
    await run('submit-adjustment', { id: found.id })
    await run('approve-adjustment', { id: found.id })
    expect((await at(v))!.onHand).toBe(6)
  })

  it('fişe raftaki mal ve süresi geçen lotlar ekrandan eklenir', async () => {
    const v = await product('Krem', { tracking: 'lot', expiryTracked: true })
    await stockUp(v, '5', { code: 'ESKI', expiryDate: day(-2) })
    await stockUp(v, '5', { code: 'YENI', expiryDate: day(90) })
    const res = await web.post('/stock/adjustments', { warehouseId: main.id, reason: 'expired', date: TODAY, notes: '' })
    const path = res.headers.get('location')!
    expect((await web.get(path)).text).toContain('Süresi geçen lotların tümünü ekle')
    expect((await web.post(`${path}/lines`, { expired: '1' })).status).toBe(303)
    const page = (await web.get(path)).text
    expect(page).toContain('ESKI')
    expect((await q<Adjustment>('get-adjustment', { id: path.split('/').pop() })).lines).toHaveLength(1)
    expect((await web.post(`${path}/lines`, { quant: `${v}|${main.stockLocationId}||YENI`, qty: '2' })).status).toBe(303)
    expect((await q<Adjustment>('get-adjustment', { id: path.split('/').pop() })).lines).toHaveLength(2)
  })

  it('stok kartı: depolar, bekleyen çıkış, gelecek mal ve yürüyen bakiyeli ekstre', async () => {
    const v = await product('Halı')
    await stockUp(v, '10')
    await send(v, '4')
    await order('delivery', main.id, v, '9')
    await order('receipt', main.id, v, '7')
    const card = await q<{ warehouses: unknown[]; demands: Array<{ qty: string; reserved: string }>; supplies: Array<{ qty: string }>; ledger: { opening: string; closing: string; rows: Array<{ in: string; out: string; balance: string }> } }>('get-stock-card', { variantId: v, warehouseId: main.id, from: TODAY, to: TODAY })
    expect(card.warehouses).toHaveLength(2)
    expect(card.demands).toMatchObject([{ qty: '9.000', reserved: '6.000' }])
    expect(card.supplies.map((s) => Number(s.qty)).sort()).toEqual([4, 7])
    expect(card.ledger).toMatchObject({ opening: '0.000', closing: '6.000' })
    expect(card.ledger.rows.map((r) => [Number(r.in), Number(r.out), Number(r.balance)])).toEqual([[10, 0, 10], [0, 4, 6]])
    // Depolar arası geçiş şirket toplamını değiştirmez.
    expect((await q<{ ledger: { closing: string } }>('get-stock-card', { variantId: v, from: TODAY, to: TODAY })).ledger.closing).toBe('10.000')
    const page = await web.get(`/stock/products/${v}`)
    expect(page.status).toBe(200)
    expect(page.text).toContain('Stok ekstresi')
    expect((await web.get('/stock/products')).text).toContain('Halı')
  })

  it('raf düzeni tek seferde açılır, var olan atlanır, etiketi basılır', async () => {
    const res = await web.post('/stock/locations/grid', { warehouseId: store.id, parentId: '', aisles: 'A-B', racks: '2', levels: '3', barcodes: 'true' })
    expect(res.headers.get('location')).toContain('created=12&skipped=0')
    expect(await run<unknown>('create-shelf-grid', { warehouseId: store.id, aisles: 'A-C', racks: 2, levels: 3 })).toEqual({ created: 6, skipped: 12 })
    const labels = (await web.get(`/stock/locations/labels?warehouseId=${store.id}`)).text
    expect(labels).toContain('MGZ-A-01-1')
    expect((await web.post('/stock/locations/grid', { warehouseId: store.id, aisles: 'A-Z', racks: '99', levels: '9' })).status).toBe(422)
  })

  it('depo işleri: seçilen sevkler tek listede yazdırılır ve birlikte toplanır', async () => {
    const two = await run<{ id: string; stockLocationId: string }>('create-warehouse', { code: 'IKI', name: 'İkinci', deliverySteps: 2 })
    const v = await product('Defter')
    const r = await order('receipt', two.id, v, '10', {}, { unitCost: '1' })
    await run('validate-transfer', { id: r.id })
    const [a, b] = [await order('delivery', two.id, v, '3'), await order('delivery', two.id, v, '4')]
    const short = await order('delivery', two.id, v, '9')
    const print = await web.post('/stock/work/pick', { ids: [a.id, b.id], print: '1' })
    const list = (await web.get(print.headers.get('location')!)).text
    expect(list).toContain(a.number)
    expect(list).toContain(b.number)
    const done = await web.post('/stock/work/pick', { ids: [a.id, b.id, short.id] })
    expect(done.status).toBe(422)
    expect(done.text).toContain(`${short.number}: eksik malı var`)
    expect((await q('get-transfer', { id: a.id })).stage).toBe('picked')
    expect((await web.get('/stock/work?tab=ship')).text).toContain(b.number)
  })

  it('sayım: sayılmayana sıfır yazılır, incelemede seçilen satır yeniden sayılır', async () => {
    const [v, w] = [await product('Kupa'), await product('Tabak')]
    await stockUp(v, '5')
    await stockUp(w, '5')
    interface Count { id: string; status: string; lines: Array<{ id: string; variantId: string; qtyCounted: string | null; recount: boolean }> }
    const c = await run<Count>('create-count', { warehouseId: main.id, type: 'product', variantIds: [v, w], countDate: TODAY })
    const started = await run<Count>('start-count', { id: c.id })
    expect((await web.get(`/stock/counts/${c.id}/sheet`)).text).toContain('Kupa')
    await run('save-count-entries', { id: c.id, entries: [{ lineId: started.lines.find((l) => l.variantId === v)!.id, qtyCounted: '4' }] })
    expect((await web.post(`/stock/counts/${c.id}/zero`)).status).toBe(303)
    await run('review-count', { id: c.id })
    const line = started.lines.find((l) => l.variantId === w)!
    expect((await web.get(`/stock/counts/${c.id}`)).text).toContain('Fark değeri')
    expect((await web.post(`/stock/counts/${c.id}/recount`, {})).status).toBe(422)
    expect((await web.post(`/stock/counts/${c.id}/recount`, { lineIds: line.id })).status).toBe(303)
    expect(await q<Count>('get-count', { id: c.id })).toMatchObject({ status: 'in_progress' })
    const again = (await q<Count>('get-count', { id: c.id })).lines.find((l) => l.id === line.id)!
    expect(again).toMatchObject({ qtyCounted: null, recount: true })
    await run('save-count-entries', { id: c.id, entries: [{ lineId: line.id, qtyCounted: '5' }] })
    await run('review-count', { id: c.id })
    await run('validate-count', { id: c.id })
    expect([(await at(v))!.onHand, (await at(w))!.onHand]).toEqual([4, 5])
  })

  it('yeni ekranlar açılır', async () => {
    for (const path of ['workspace', 'work', 'work?tab=receive', 'products?state=out', 'adjustments', 'adjustments/new', 'quants', 'internal?status=late', `deliveries?warehouseId=${main.id}`, 'locations', 'locations/grid', 'settings', `warehouses/${main.id}`, 'internal/new', 'counts', 'reports/abc', 'reports/expiry', 'receipts']) {
      const page = await web.get(`/stock/${path}`)
      // Satır ortasındaki Edge etiketi işlenmez, sayfaya kod olarak düşer.
      expect([path, page.status, page.text.includes('@!component')]).toEqual([path, 200, false])
    }
  })
})
