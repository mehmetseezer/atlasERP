/**
 * Module builder · satırlı belge: başlık, satırlar, tutar, toplam ve durum akışı üretilir, tip denetiminden geçer,
 * kurulur; komutları ve formu gerçek uygulamada çalışır. Modül var/ altında geçici köke yazılır.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { run } from '@atlas/cli'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ROOT = resolve(import.meta.dirname, '../../..')
const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Order {
  id: string
  no: string
  status: string
  qtyTotal: string
  amountTotal: string
  version: number
  lines: Array<{ id: string; sequence: number; itemId: string; qty: string; unitPrice: string; amount: string }>
}

describe('module builder · satırlı belge', () => {
  let tmp = ''
  let harness: HttpHarness
  let client: CookieClient
  let companyId = ''
  let itemId = ''
  const out: string[] = []
  const atlas = (...argv: string[]) => run(argv, { cwd: tmp, out: (l) => out.push(l), err: (l) => out.push(l) })
  const ok = (...argv: string[]) => expect(atlas(...argv), `${argv.join(' ')}: ${out.at(-1)}`).toBe(0)
  const cmd = <T>(name: string, input: unknown) => harness.dispatch<T>(`atolye.${name}.v1`, input, companyId)
  const ask = <T>(name: string, input: unknown = {}) => harness.query<T>(`atolye.${name}.v1`, input, companyId)
  const node = (...args: string[]) => {
    const r = spawnSync(process.execPath, args, { cwd: tmp, encoding: 'utf8' })
    return { ok: r.status === 0, output: r.stdout + r.stderr }
  }

  /** Ayrı süreçte çalışır: aynı dosyayı süreç içinde ikinci bir SQLite kitaplığıyla açıp kapatmak kilitleri düşürür. */
  const sql = (text: string): unknown => {
    const code = `const db = new (require('node:sqlite').DatabaseSync)(process.argv[1]); const q = process.argv[2]; db.exec('PRAGMA busy_timeout = 5000')
      console.log(JSON.stringify(q.startsWith('SELECT') ? db.prepare(q).all() : (db.exec(q), null)))`
    const r = spawnSync(process.execPath, ['-e', code, harness.dbFile, text], { encoding: 'utf8' })
    expect(r.status, r.stderr).toBe(0)
    return JSON.parse(r.stdout)
  }

  beforeAll(async () => {
    mkdirSync(join(ROOT, 'var'), { recursive: true })
    tmp = mkdtempSync(join(ROOT, 'var', 'builder-lines-'))
    ok('module:new', 'atolye', '--name', 'Atölye')
    ok('make:entity', 'atolye', 'item', '--label', 'Malzeme', '--fields', 'code:code!=Kod,name:text!=Ad')
    ok(
      'make:entity', 'atolye', 'order', '--label', 'Sipariş', '--plural-label', 'Siparişler',
      '--fields', 'no:number(SP-{YYYY}-{SEQ:5})=Sipariş no,customer:text!=Müşteri,supplierItemId:relation(item)=Ana malzeme',
      '--states', 'draft=Taslak,confirmed=Onaylandı,cancelled=İptal',
      '--transitions', 'confirm=Onayla:draft>confirmed!,cancel=İptal et:draft|confirmed>cancelled',
      '--lines', "itemId:relation(item)!=Malzeme,note:text=Açıklama 'kısa',unit:select(ad=Adet|kg=Kilogram)!~ad=Birim,qty:decimal!~1=Miktar,unitPrice:money!=Birim fiyat,urgent:bool=Acil,dueOn:date=Termin,remark:textarea=Not",
      '--line-amount', 'qty*unitPrice=Tutar', '--line-totals', 'qty=Toplam miktar,amount=Genel toplam'
    )
    // Fiş: iki toplamlı, durumsuz; tutar hesabı yok, sayı alanları isteğe bağlı
    ok(
      'make:entity', 'atolye', 'voucher', '--label', 'Fiş', '--plural-label', 'Fişler', '--fields', 'title:text!=Başlık',
      '--lines', 'account:text!=Hesap,debit:money=Borç,credit:money=Alacak,pieces:int=Adet',
      '--line-totals', 'debit=Borç toplamı,credit=Alacak toplamı,pieces'
    )
    // Tutar ve toplamı olmayan, başlığında bağlantı bulunmayan en sade satır
    ok('make:entity', 'atolye', 'checklist', '--fields', 'title:text!=Başlık', '--lines', 'step:text!=Adım,done:bool=Bitti')
    harness = await startHttpApp({
      installModules: ['base', 'atolye'],
      env: { ATLAS_ADDONS_PATH: `${join(ROOT, 'addons')},${join(tmp, 'addons')}` },
    })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    itemId = (await cmd<{ id: string }>('create-item', { code: 'VIDA', name: 'Vida' })).id
    client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    await client.get('/')
  }, 120_000)

  afterAll(async () => {
    await harness?.close()
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('üretilen kod tip denetiminden, birim testlerinden ve module:validate denetiminden geçer', () => {
    const tsconfig = join(tmp, 'typecheck.json')
    writeFileSync(
      tsconfig,
      JSON.stringify({
        extends: join(ROOT, 'tsconfig.base.json'),
        include: ['addons/**/*.ts'],
        compilerOptions: { noEmit: true },
      })
    )
    expect(node(join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', tsconfig).output).toBe('')
    writeFileSync(join(tmp, 'vitest.config.mjs'), 'export default {}\n')
    const vitest = node(join(ROOT, 'node_modules/vitest/vitest.mjs'), 'run', '--root', tmp)
    expect(vitest.ok, vitest.output).toBe(true)
    expect(atlas('module:validate', 'atolye', '--strict'), out.join('\n')).toBe(0)
  }, 120_000)

  const line = (qty: string, unitPrice: string, more = {}) => ({ itemId, unit: 'ad', qty, unitPrice, ...more })

  it('tutar bir kez yuvarlanır, toplamlar saklanır; kayıtlı satır kimliğini korur', async () => {
    // 3 × 0,3349 = 1,0047; 1,1 × 0,95 = 1,045 → 1,05
    const created = await cmd<Order>('create-order', { customer: 'Acme', lines: [line('3', '0,3349'), line('1.1', '0.95')] })
    expect(created.lines.map((l) => [l.sequence, l.amount])).toEqual([[1, '1.00'], [2, '1.05']])
    expect(created).toMatchObject({ qtyTotal: '4.1000', amountTotal: '2.05', version: 1 })
    const [first, second] = created.lines
    const updated = await cmd<Order>('update-order', {
      id: created.id,
      version: 1,
      customer: 'Acme',
      lines: [{ ...line('10', '2'), id: second!.id }, line('1', '5')],
    })
    expect(updated).toMatchObject({ amountTotal: '25.00', version: 2 })
    expect(updated.lines[0]).toMatchObject({ id: second!.id, sequence: 1, amount: '20.00' })
    expect(updated.lines.map((l) => l.id)).not.toContain(first!.id)
    expect(await ask<Order>('get-order', { id: created.id })).toEqual(updated)
    expect(await ask<Order[]>('list-orders')).toMatchObject([{ amountTotal: '25.00' }])

    await expect(cmd('update-order', { id: created.id, version: 1, customer: 'X', lines: [] })).rejects.toThrow()
    await expect(cmd('update-order', { id: created.id, version: 2, customer: 'X' })).rejects.toThrow()
    await expect(cmd('create-order', { customer: 'X', lines: [line('1', '1', { itemId: 'yok' })] })).rejects.toThrow()
    expect((await ask<Order>('get-order', { id: created.id })).lines).toHaveLength(2)

    // Toplam sonradan eklenmişse eski belgede boştur; satırlardan hesaplanır.
    sql('UPDATE atolye_orders SET amount_total = NULL; UPDATE atolye_order_lines SET amount = NULL')
    expect(await ask<Order>('get-order', { id: created.id })).toMatchObject({ amountTotal: '25.00', qtyTotal: updated.qtyTotal })
    expect(await ask<Order[]>('list-orders')).toMatchObject([{ amountTotal: '25.00' }])

    await cmd('delete-order', { id: created.id })
    expect(sql('SELECT count(*) AS n FROM atolye_order_lines')).toEqual([{ n: 0 }])
  })

  it('satır isteyen düğme satırsız belgede çalışmaz; iptal çalışır; onaylı belge düzenlenmez', async () => {
    const empty = await cmd<Order>('create-order', { customer: 'Boş', lines: [] })
    await expect(cmd('confirm-order', { id: empty.id, version: 1 })).rejects.toThrow('En az bir satır girin.')
    expect(await cmd<Order>('cancel-order', { id: empty.id, version: 1 })).toMatchObject({ status: 'cancelled', lines: [] })
    const full = await cmd<Order>('create-order', { customer: 'Dolu', lines: [line('1', '1')] })
    const confirmed = await cmd<Order>('confirm-order', { id: full.id, version: 1 })
    expect(confirmed).toMatchObject({ status: 'confirmed', lines: [{ amount: '1.00' }] })
    await expect(cmd('update-order', { id: full.id, version: 2, customer: 'x', lines: [] })).rejects.toThrow('Taslak')
  })

  it('form: boş satır atlanır, hata kendi satırında görünür, kayıt satırlarıyla açılır', async () => {
    const fresh = await client.get('/atolye/orders/new')
    expect(fresh.status).toBe(200)
    expect(fresh.text).toContain('Satır ekle')
    expect(fresh.text).toContain('name="l0_qty"')
    expect(fresh.text).toContain('name="l__i___qty"')

    const form = {
      customer: 'Form',
      lineCount: '4',
      l0_itemId: itemId, l0_unit: 'kg', l0_qty: '2,5', l0_unitPrice: '10', l0_urgent: 'true', l0_dueOn: '2026-03-01',
      // 1 silinmiş, 2 el değmemiş yeni satır
      l2_unit: 'ad', l2_qty: '1',
      l3_itemId: itemId, l3_unit: 'ad', l3_qty: '1', l3_unitPrice: '',
    }
    const bad = await client.post('/atolye/orders', form)
    expect(bad.status).toBe(422)
    expect(bad.text).toMatch(/id="l1_unitPrice-error"[^>]*>[\s\S]{0,120}zorunlu/)
    expect(bad.text).not.toContain('name="l2_qty"')

    const saved = await client.post('/atolye/orders', { ...form, l3_unitPrice: '4' })
    expect(saved.status, saved.text).toBe(303)
    const url = saved.headers.get('location')!
    const id = url.split('/').pop()!.split('?')[0]!
    const page = await client.get(url)
    expect(page.text).toContain('29,00')
    expect(page.text).toContain('Toplam miktar')
    expect((await client.get('/atolye/orders')).text).toContain('29,00')

    const done = await client.post(`/atolye/orders/${id}/confirm`, { version: '1' })
    expect(done.status, done.text).toBe(303)
    const locked = await client.get(`/atolye/orders/${id}`)
    expect(locked.text).not.toContain('Satır ekle')
    for (const text of ['VIDA · Vida', 'Kilogram', '01.03.2026', '25,00', 'Evet']) expect(locked.text).toContain(text)
  })

  it('çok satırlı belge eksiksiz kaydedilir (form alan sınırı)', async () => {
    const count = 300
    const form: Record<string, string> = { customer: 'Çok satır', lineCount: String(count) }
    for (let i = 0; i < count; i++)
      Object.assign(form, { [`l${i}_itemId`]: itemId, [`l${i}_unit`]: 'ad', [`l${i}_qty`]: '1', [`l${i}_unitPrice`]: '1', [`l${i}_note`]: `n${i}` })
    const saved = await client.post('/atolye/orders', form)
    expect(saved.status).toBe(303)
    const id = saved.headers.get('location')!.split('/').pop()!.split('?')[0]!
    const order = await ask<Order>('get-order', { id })
    expect(order.lines).toHaveLength(count)
    expect(order.amountTotal).toBe('300.00')
  }, 60_000)

  it('durumsuz belge satırsız kaydedilmez; isteğe bağlı sayılar toplanır', async () => {
    await expect(cmd('create-voucher', { title: 'x', lines: [] })).rejects.toThrow('En az bir satır girin.')
    const lines = [{ account: '100', debit: '5,5', pieces: 2 }, { account: '600', credit: '5.5' }]
    expect(await cmd('create-voucher', { title: 'Açılış', lines })).toMatchObject({
      debitTotal: '5.5000',
      creditTotal: '5.5000',
      piecesTotal: '2',
    })
    expect((await client.get('/atolye/vouchers')).text).toContain('Borç toplamı')
    const saved = await client.post('/atolye/checklists', { title: 'Liste', lineCount: '1', l0_step: 'Bir', l0_done: 'true' })
    expect(saved.status, saved.text).toBe(303)
    expect((await client.get(saved.headers.get('location')!)).text).toMatch(/name="l0_done"[^>]*checked/)
  })
})
