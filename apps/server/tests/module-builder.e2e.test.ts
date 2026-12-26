/**
 * Module builder (Modül Kitapçığı "Module builder", Mimari Kitapçık 9.4–9.5): `atlas module:new`
 * ve `atlas make:entity` ile üretilen modül tip denetiminden geçer, kurulur, komutları çalışır ve
 * ekranları açılır. Modül, depoyu kirletmemek için var/ altında geçici bir addons köküne üretilir.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { run } from '@atlas/cli'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ROOT = resolve(import.meta.dirname, '../../..')
const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Warehouse {
  id: string
  code: string
  name: string
  capacity: string | null
  floors: number | null
  active: boolean
  version: number
}

interface Transfer {
  id: string
  code: string
  status: string
  version: number
}

interface Shipment {
  id: string
  priority: string
  mode: string | null
  warehouseId: string
  customerId: string | null
  version: number
}

describe('Module builder · module:new ve make:entity', () => {
  let tmp: string
  let harness: HttpHarness
  let companyId: string
  const out: string[] = []
  const atlas = (...argv: string[]) => run(argv, { cwd: tmp, out: (l) => out.push(l), err: (l) => out.push(l) })
  const cmd = <T>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)
  const ask = <T>(name: string, input: unknown) => harness.query<T>(name, input, companyId)

  beforeAll(async () => {
    tmp = mkdtempSync(join(ROOT, 'var', 'builder-'))
    expect(atlas('module:new', 'depo', '--name', 'Depo yönetimi', '--icon', 'ti ti-box')).toBe(0)
    expect(
      atlas(
        'make:entity',
        'depo',
        'warehouse',
        '--label',
        'Depo',
        '--plural-label',
        'Depolar',
        '--fields',
        'code:code!=Kod,name:text!=Ad,capacity:decimal=Kapasite,openedOn:date=Açılış tarihi,rent:money=Kira,floors:int=Kat sayısı,active:bool=Etkin,notes:textarea=Açıklama'
      )
    ).toBe(0)
    expect(
      atlas('make:entity', 'depo', 'bin-location', '--label', 'Raf', '--fields', 'name:text!=Ad,level:int!=Seviye')
    ).toBe(0)
    expect(
      atlas(
        'make:entity',
        'depo',
        'transfer',
        '--label',
        'Transfer',
        '--plural-label',
        'Transferler',
        '--fields',
        'code:code!=Kod,note:text=Not',
        '--states',
        'draft=Taslak,approved=Onaylandı,done=Tamamlandı,cancelled=İptal',
        '--transitions',
        'approve=Onayla@Onay:draft>approved,complete=Tamamla:approved>done,cancel=İptal et:draft|approved>cancelled'
      )
    ).toBe(0)
    // Kayıt bağlantısı: aynı modül (depo), kendisi (üst sevkiyat) ve başka modül (cari.customer)
    expect(atlas('module:new', 'cari', '--name', 'Cari')).toBe(0)
    expect(
      atlas('make:entity', 'cari', 'customer', '--label', 'Müşteri', '--fields', 'code:code!=Kod,name:text!=Ad')
    ).toBe(0)
    expect(
      atlas(
        'make:entity',
        'depo',
        'shipment',
        '--label',
        'Sevkiyat',
        '--fields',
        'title:text!=Başlık,priority:select(low=Düşük|high=Yüksek (acil, aynı gün))!=Öncelik,mode:select(road=Kara|air=Hava)=Taşıma,warehouseId:relation(warehouse)!=Çıkış deposu,returnWarehouseId:relation(warehouse)=İade deposu,parentId:relation(shipment)=Üst sevkiyat,customerId:relation(cari.customer)=Müşteri'
      )
    ).toBe(0)
    // npm install'ın kuracağı çalışma alanı bağlantısı
    mkdirSync(join(tmp, 'node_modules/@atlas'), { recursive: true })
    symlinkSync(join(tmp, 'addons/cari'), join(tmp, 'node_modules/@atlas/addon-cari'), 'junction')
    expect(atlas('make:event', 'depo', 'transfer-done', '--fields', 'transferId:text!=Transfer,qty:int=Miktar')).toBe(0)
    expect(atlas('make:permission', 'depo', 'report.read', '--label', 'Depo raporlarını görüntüle')).toBe(0)
    expect(atlas('make:migration', 'depo', 'add-transfer-zone')).toBe(0)
    harness = await startHttpApp({
      installModules: ['base', 'cari', 'depo'],
      env: { ATLAS_ADDONS_PATH: `${join(ROOT, 'addons')},${join(tmp, 'addons')}` },
    })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
  }, 120_000)

  afterAll(async () => {
    await harness?.close()
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('üretilen kod tip denetiminden geçer', () => {
    const tsconfig = join(tmp, 'typecheck.json')
    writeFileSync(
      tsconfig,
      JSON.stringify({
        extends: join(ROOT, 'tsconfig.base.json'),
        include: ['addons/**/*.ts'],
        compilerOptions: { noEmit: true },
      })
    )
    const tsc = spawnSync(process.execPath, [join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', tsconfig], {
      cwd: tmp,
      encoding: 'utf8',
    })
    expect(tsc.stdout + tsc.stderr).toBe('')
    expect(tsc.status).toBe(0)
  }, 120_000)

  it('var olan dosyanın üzerine yazmaz; hatalı alan tanımı 2 ile çıkar', () => {
    expect(atlas('module:new', 'depo')).toBe(2)
    expect(atlas('make:entity', 'depo', 'warehouse', '--fields', 'name:text')).toBe(2)
    expect(atlas('make:entity', 'depo', 'shelf', '--fields', 'name:string')).toBe(2)
    expect(out.join('\n')).toContain(
      'tür text, code, textarea, int, decimal, money, date, bool, select, relation, number, secret olmalı'
    )
  })

  it('komutlar: oluştur, kod tekilliği, doğrulama, güncelle, sil', async () => {
    const created = await cmd<Warehouse>('depo.create-warehouse.v1', {
      code: 'ist-01',
      name: 'İstanbul ana depo',
      capacity: '1250,5',
      floors: 3,
      active: true,
    })
    expect(created).toMatchObject({ code: 'IST-01', capacity: '1250.5', floors: 3, active: true, version: 1 })
    await expect(cmd('depo.create-warehouse.v1', { code: 'IST-01', name: 'İkinci' })).rejects.toThrow(/Geçersiz girdi/)
    await expect(cmd('depo.create-warehouse.v1', { code: 'X', name: '', capacity: 'abc' })).rejects.toThrow(
      /Geçersiz girdi/
    )
    const updated = await cmd<Warehouse>('depo.update-warehouse.v1', {
      id: created.id,
      version: 1,
      code: 'IST-01',
      name: 'İstanbul merkez depo',
    })
    expect(updated).toMatchObject({ name: 'İstanbul merkez depo', capacity: null, active: false, version: 2 })
    await expect(
      cmd('depo.update-warehouse.v1', { id: created.id, version: 1, code: 'IST-01', name: 'Eski sürüm' })
    ).rejects.toThrow()
    const list = await ask<Warehouse[]>('depo.list-warehouses.v1', {})
    expect(list.map((w) => w.code)).toEqual(['IST-01'])
    const shelf = await cmd<{ id: string }>('depo.create-bin-location.v1', { name: 'A rafı', level: 2 })
    await cmd('depo.delete-bin-location.v1', { id: shelf.id })
    expect(await ask<unknown[]>('depo.list-bin-locations.v1', {})).toEqual([])
  })

  it('ekranlar: çalışma alanı, liste, yeni kayıt, form hatası, kayıt ve silme', async () => {
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    for (const [path, text] of [
      ['/depo/workspace', 'Depo yönetimi'],
      ['/depo/warehouses', 'IST-01'],
      ['/depo/warehouses/new', 'Yeni depo'],
      ['/depo/bin-locations', 'Henüz kayıt yok'],
    ] as const) {
      const page = await client.get(path)
      expect(page.status, path).toBe(200)
      expect(page.text, path).toContain(text)
      expect(page.text, path).not.toContain('@!component')
    }
    const bad = await client.post('/depo/warehouses', { code: 'ANK 01', name: '' })
    expect(bad.status).toBe(422)
    expect(bad.text).toContain('büyük harf, rakam, - ve _')
    const ok = await client.post('/depo/warehouses', {
      code: 'ANK-01',
      name: 'Ankara depo',
      active: 'true',
      floors: '2',
    })
    expect(ok.status).toBe(303)
    const show = await client.get(ok.headers.get('location')!)
    expect(show.text).toContain('Kaydedildi.')
    expect(show.text).toContain('Ankara depo')
    const id = ok.headers.get('location')!.split('/').pop()!.split('?')[0]!
    expect((await client.get(`/depo/warehouses/${id}/delete`)).text).toContain('silinsin mi?')
    expect((await client.post(`/depo/warehouses/${id}/delete`)).status).toBe(303)
    const after = await ask<Warehouse[]>('depo.list-warehouses.v1', {})
    expect(after.map((w) => w.code)).toEqual(['IST-01'])
  })

  it('module:validate üretilen modülü temiz bulur (5.7)', () => {
    out.length = 0
    expect(atlas('module:validate', 'depo', '--strict')).toBe(0)
    expect(out.join('\n')).toContain('0 hata, 0 uyarı')
  })

  it('durum makinesi: geçiş komutları, kaynak durum denetimi, düzenleme kilidi', async () => {
    const t = await cmd<Transfer>('depo.create-transfer.v1', { code: 'TR-1' })
    expect(t).toMatchObject({ status: 'draft', version: 1 })
    await expect(cmd('depo.complete-transfer.v1', { id: t.id, version: 1 })).rejects.toThrow(
      /"Tamamla" bu durumda yapılamaz \(şu an: Taslak\)/
    )
    const approved = await cmd<Transfer>('depo.approve-transfer.v1', { id: t.id, version: 1 })
    expect(approved).toMatchObject({ status: 'approved', version: 2 })
    await expect(cmd('depo.update-transfer.v1', { id: t.id, version: 2, code: 'TR-1', note: 'x' })).rejects.toThrow(
      /Yalnızca "Taslak" durumundaki kayıt değiştirilebilir/
    )
    await expect(cmd('depo.delete-transfer.v1', { id: t.id })).rejects.toThrow(/Yalnızca "Taslak"/)
    await expect(cmd('depo.approve-transfer.v1', { id: t.id, version: 1 })).rejects.toThrow()
    const done = await cmd<Transfer>('depo.complete-transfer.v1', { id: t.id, version: 2 })
    expect(done.status).toBe('done')
    await expect(cmd('depo.cancel-transfer.v1', { id: t.id, version: 3 })).rejects.toThrow(/İptal et/)
  })

  it('süreç ekranı: adımlar, rozet, izinli ve duruma uygun düğmeler', async () => {
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    const created = await client.post('/depo/transfers', { code: 'TR-2', note: 'Raf değişimi' })
    expect(created.status).toBe(303)
    const url = created.headers.get('location')!.split('?')[0]!
    const draft = await client.get(url)
    expect(draft.text).toContain('Süreç')
    expect(draft.text).toMatch(/aria-label="Onay"[\s\S]*Onayla[\s\S]*aria-label="Süreç"[\s\S]*Tamamla/)
    expect(draft.text).toContain('ax-step--current')
    expect(draft.text).toMatch(/form="act-complete"[^>]*disabled|disabled[^>]*form="act-complete"/)
    expect(draft.text).toContain('Bu durumda yapılamaz (şu an: Taslak)')
    const approve = await client.post(`${url}/approve`, { version: '1' })
    expect(approve.status).toBe(303)
    const approved = await client.get(approve.headers.get('location')!)
    expect(approved.text).toContain('Onaylandı')
    expect(approved.text).not.toContain('Kaydet')
    const list = await client.get('/depo/transfers')
    expect(list.text).toContain('Onaylandı')
    const again = await client.post(`${url}/approve`, { version: '2' })
    expect(again.status).toBe(422)
    expect(again.text).toContain('"Onayla" bu durumda yapılamaz (şu an: Onaylandı)')
  })

  it('seçim listesi ve kayıt bağlantısı: doğrulama, varlık denetimi, bağlı kaydın silinmesi', async () => {
    const wh = await cmd<Warehouse>('depo.create-warehouse.v1', { code: 'SVK', name: 'Sevk deposu' })
    const customer = await cmd<{ id: string }>('cari.create-customer.v1', { code: 'C-1', name: 'Örnek müşteri' })
    const base = { title: 'S1', priority: 'high', warehouseId: wh.id }
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    /** Formda hata gösterilen alanlar */
    const issuesOf = async (values: Record<string, string>, path = '') => {
      const page = await client.post(`/depo/shipments${path}`, values)
      expect(page.status).toBe(422)
      return [...page.text.matchAll(/<p id="(\w+)-error"/g)].map((m) => m[1])
    }
    expect(await issuesOf({ title: 'S1' })).toEqual(['priority', 'warehouseId'])
    expect(await issuesOf({ ...base, priority: 'urgent', mode: 'sea' })).toEqual(['priority', 'mode'])
    expect(await issuesOf({ ...base, warehouseId: 'yok', customerId: 'yok' })).toEqual(['warehouseId', 'customerId'])

    const s = await cmd<Shipment>('depo.create-shipment.v1', { ...base, customerId: customer.id })
    expect(s).toMatchObject({ priority: 'high', mode: null, warehouseId: wh.id, customerId: customer.id })
    expect(await issuesOf({ ...base, version: '1', parentId: s.id }, `/${s.id}`)).toEqual(['parentId'])

    await expect(cmd('depo.delete-warehouse.v1', { id: wh.id })).rejects.toThrow(/başka kayıtlarda kullanılıyor/)
    // Başka modülün kaydına foreign key kurulmaz: silinen müşteri, değişmeyen bağlantıyı bozmaz.
    await cmd('cari.delete-customer.v1', { id: customer.id })
    const kept = await cmd<Shipment>('depo.update-shipment.v1', {
      ...base,
      id: s.id,
      version: 1,
      title: 'S1b',
      customerId: customer.id,
    })
    expect(kept.customerId).toBe(customer.id)
    await cmd('depo.delete-shipment.v1', { id: s.id })
    await cmd('depo.delete-warehouse.v1', { id: wh.id })
  })

  it('seçim listesi ve kayıt bağlantısı ekranları: seçenekler, etiketler, hata', async () => {
    const wh = await cmd<Warehouse>('depo.create-warehouse.v1', { code: 'IZM', name: 'İzmir depo' })
    const customer = await cmd<{ id: string }>('cari.create-customer.v1', { code: 'C-2', name: 'Ege Ticaret' })
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    const blank = await client.get('/depo/shipments/new')
    expect(blank.status).toBe(200)
    for (const text of ['Yüksek (acil, aynı gün)', 'IZM · İzmir depo', 'C-2 · Ege Ticaret'])
      expect(blank.text).toContain(text)
    const bad = await client.post('/depo/shipments', { title: 'Sevk', priority: '', warehouseId: 'yok' })
    expect(bad.status).toBe(422)
    const ok = await client.post('/depo/shipments', {
      title: 'Sevk',
      priority: 'low',
      mode: '',
      warehouseId: wh.id,
      customerId: customer.id,
    })
    expect(ok.status).toBe(303)
    const list = await client.get('/depo/shipments')
    expect(list.text).toContain('Düşük')
    expect(list.text).toContain('IZM · İzmir depo')
    const url = ok.headers.get('location')!.split('?')[0]!
    expect((await client.get(url)).text).toMatch(/<option value="low" selected/)
    await cmd('cari.delete-customer.v1', { id: customer.id })
    expect((await client.get(url)).text).toContain('Listede olmayan kayıt')

    // Bağlı kayıtları görme izni olmayan kullanıcı ekranı açar ve bağlantıya dokunmadan kaydeder.
    const role = await cmd<{ id: string }>('base.create-role.v1', {
      name: 'Sevkiyatçı',
      permissions: ['depo.shipment.read', 'depo.shipment.update'],
    })
    const password = 'Kapali-Kutu-2026'
    await cmd('base.create-user.v1', { name: 'Sevkiyatçı', email: 'sevk@acme.test', password, roleIds: [role.id] })
    const limited = harness.client()
    await limited.login('sevk@acme.test', password)
    const page = await limited.get(url)
    expect(page.status).toBe(200)
    expect(page.text).not.toContain('İzmir depo')
    const saved = await limited.post(url, {
      title: 'Sevk 2',
      priority: 'low',
      warehouseId: wh.id,
      customerId: customer.id,
      version: '1',
    })
    expect(saved.status).toBe(303)
  })
})
