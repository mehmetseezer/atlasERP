/**
 * Module builder · var olan modüle kayıt ekleme: `atlas make:entity` stok modülünün yerleşiminde
 * (tablo tipleri application/rows.ts, tablolar `deps.t` ile bağlı) çalışır. Depoyu kirletmemek için
 * base, product ve stock var/ altındaki geçici bir addons köküne kopyalanır; kayıt orada üretilir,
 * tip denetiminden geçer, kurulur, komutları ve ekranları çalışır.
 */
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { run } from '@atlas/cli'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ROOT = resolve(import.meta.dirname, '../../..')
const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Bin {
  id: string
  code: string
  name: string
  capacity: string | null
  version: number
}

describe('Module builder · make:entity stok modülünde', () => {
  let tmp: string
  let harness: HttpHarness
  let companyId: string
  const out: string[] = []
  const atlas = (...argv: string[]) => run(argv, { cwd: tmp, out: (l) => out.push(l), err: (l) => out.push(l) })
  const read = (path: string) => readFileSync(join(tmp, 'addons/stock', path), 'utf8')

  beforeAll(async () => {
    tmp = mkdtempSync(join(ROOT, 'var', 'builder-stock-'))
    for (const id of ['base', 'contacts', 'product', 'stock'])
      cpSync(join(ROOT, 'addons', id), join(tmp, 'addons', id), {
        recursive: true,
        filter: (src) => !src.includes('node_modules'),
      })
    expect(
      atlas(
        'make:entity',
        'stock',
        'bin',
        '--label',
        'Raf',
        '--plural-label',
        'Raflar',
        '--fields',
        'code:code!=Kod,name:text!=Ad,capacity:decimal=Kapasite'
      ),
      out.join('\n')
    ).toBe(0)
    harness = await startHttpApp({
      installModules: ['base', 'product', 'stock'],
      env: { ATLAS_ADDONS_PATH: join(tmp, 'addons') },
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

  it('kayıt rows.ts arayüzüne ve deps.t bağlamasına eklenir', () => {
    expect(read('application/rows.ts')).toContain("import type { BinRow } from './bin.ts'")
    expect(read('application/rows.ts')).toMatch(/bins: ScopedTable<BinRow>\n\s*\/\/ atlas:table-types/)
    expect(read('infrastructure/tables.ts')).toContain("bins: data.table<BinRow>('stock_bins'),")
    expect(read('index.ts')).toContain('...binCommandHandlers(deps.t.bins),')
    expect(read('index.ts')).toContain('...binQueryHandlers(deps.t.bins),')
    expect(read('infrastructure/migrations/0013_create_stock_bins.sql')).toContain('CREATE TABLE stock_bins')
  })

  it('üretilen kod tip denetiminden geçer', () => {
    const tsconfig = join(tmp, 'typecheck.json')
    writeFileSync(
      tsconfig,
      JSON.stringify({
        extends: join(ROOT, 'tsconfig.base.json'),
        include: ['addons/stock/**/*.ts'],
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

  it('komutlar ve sorgular çalışır; stok kendi kayıtlarını korur', async () => {
    const created = await harness.dispatch<Bin>(
      'stock.create-bin.v1',
      { code: 'a-01', name: 'A koridoru 1', capacity: '12,5' },
      companyId
    )
    expect(created).toMatchObject({ code: 'A-01', capacity: '12.5', version: 1 })
    const list = await harness.query<Bin[]>('stock.list-bins.v1', {}, companyId)
    expect(list.map((b) => b.code)).toEqual(['A-01'])
    const warehouses = await harness.query<unknown[]>('stock.list-warehouses.v1', {}, companyId)
    expect(Array.isArray(warehouses)).toBe(true)
  })

  it('ekranlar: çalışma alanı kutucuğu, liste ve yeni kayıt', async () => {
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    for (const [path, text] of [
      ['/stock/workspace', 'Raflar'],
      ['/stock/bins', 'A-01'],
      ['/stock/bins/new', 'Yeni raf'],
    ] as const) {
      const page = await client.get(path)
      expect(page.status, path).toBe(200)
      expect(page.text, path).toContain(text)
    }
  })

  it('module:validate stok modülünü temiz bulur', () => {
    out.length = 0
    expect(atlas('module:validate', 'stock', '--strict')).toBe(0)
    expect(out.join('\n')).toContain('0 hata, 0 uyarı')
  })
})
