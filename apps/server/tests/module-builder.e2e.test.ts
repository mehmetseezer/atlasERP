/**
 * Module builder (Modül Kitapçığı "Module builder", Mimari Kitapçık 9.4–9.5): `atlas module:new`
 * ve `atlas make:entity` ile üretilen modül tip denetiminden geçer, kurulur, komutları çalışır ve
 * ekranları açılır. Modül, depoyu kirletmemek için var/ altında geçici bir addons köküne üretilir.
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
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
    harness = await startHttpApp({
      installModules: ['base', 'depo'],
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
    expect(out.join('\n')).toContain('tür text, code, textarea, int, decimal, money, date, bool olmalı')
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
})
