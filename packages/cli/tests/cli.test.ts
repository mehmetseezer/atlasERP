/** atlas CLI birim testleri: alan tanımı, adlandırma, işaretçiye ekleme, deneme modu. */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { parseFields, run } from '../src/index.ts'
import { column, pascal, plural } from '../src/naming.ts'
import { insertAt } from '../src/plan.ts'

describe('alan tanımı', () => {
  it('ad, tür, zorunluluk ve etiketi okur', () => {
    expect(parseFields('code:code!=Kod,taxNumber:text=Vergi no,active:bool')).toEqual([
      { name: 'code', column: 'code', type: 'code', required: true, label: 'Kod' },
      { name: 'taxNumber', column: 'tax_number', type: 'text', required: false, label: 'Vergi no' },
      { name: 'active', column: 'active', type: 'bool', required: false, label: 'Active' },
    ])
  })

  it('hatalı tanımları açıklamayla reddeder', () => {
    expect(() => parseFields('name:string')).toThrow(/tür text/)
    expect(() => parseFields('Name:text')).toThrow(/camelCase/)
    expect(() => parseFields('id:text')).toThrow(/zaten var/)
    expect(() => parseFields('a:text,a:int')).toThrow(/iki kez/)
    expect(() => parseFields('a:code,b:code')).toThrow(/en çok bir code/)
    expect(() => parseFields('')).toThrow(/en az bir alan/)
  })
})

describe('adlandırma', () => {
  it('kebab adlardan tür, kolon ve çoğul üretir', () => {
    expect(pascal('stock-level')).toBe('StockLevel')
    expect(column('openedOn')).toBe('opened_on')
    expect(plural('warehouse')).toBe('warehouses')
    expect(plural('category')).toBe('categories')
    expect(plural('box')).toBe('boxes')
  })
})

describe('işaretçiye ekleme', () => {
  it('satırı işaretçinin önüne aynı girintiyle ekler; işaretçi yoksa hata verir', () => {
    const text = 'const a = [\n  // atlas:items\n]\n'
    expect(insertAt('items', ['x,', 'y,'])(text)).toBe('const a = [\n  x,\n  y,\n  // atlas:items\n]\n')
    expect(() => insertAt('missing', 'x')(text)).toThrow(/atlas:missing/)
  })
})

describe('atlas komutu', () => {
  let dir = ''
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true })
  })
  const io = (lines: string[]) => ({ cwd: dir, out: (l: string) => lines.push(l), err: (l: string) => lines.push(l) })

  it('--dry-run hiçbir dosya yazmaz; --json sonucu ayrıştırılabilir verir', () => {
    dir = mkdtempSync(join(tmpdir(), 'atlas-cli-'))
    const lines: string[] = []
    expect(run(['module:new', 'depo', '--dry-run', '--json'], io(lines))).toBe(0)
    const result = JSON.parse(lines[0]!) as { ok: boolean; dryRun: boolean; files: Array<{ path: string }> }
    expect(result).toMatchObject({ ok: true, dryRun: true })
    expect(result.files.map((f) => f.path)).toContain('addons/depo/module.json')
    expect(existsSync(join(dir, 'addons/depo'))).toBe(false)
  })

  it('make:entity manifest ve kayıt dosyalarını günceller', () => {
    dir = mkdtempSync(join(tmpdir(), 'atlas-cli-'))
    const lines: string[] = []
    expect(run(['module:new', 'depo', '--name', 'Depo'], io(lines))).toBe(0)
    expect(run(['make:entity', 'depo', 'warehouse', '--fields', 'code:code!,name:text!'], io(lines))).toBe(0)
    const manifest = JSON.parse(readFileSync(join(dir, 'addons/depo/module.json'), 'utf8')) as {
      data: { tables: Array<{ name: string }> }
      permissions: string[]
    }
    expect(manifest.data.tables).toEqual([{ name: 'depo_warehouses', scope: 'company' }])
    expect(manifest.permissions).toEqual([
      'depo.workspace.read',
      'depo.warehouse.read',
      'depo.warehouse.create',
      'depo.warehouse.update',
      'depo.warehouse.delete',
    ])
    expect(
      readFileSync(join(dir, 'addons/depo/infrastructure/migrations/0001_create_depo_warehouses.sql'), 'utf8')
    ).toContain('CREATE UNIQUE INDEX depo_warehouses_code_uq ON depo_warehouses (company_id, code);')
    expect(run(['unknown'], io(lines))).toBe(2)
  })
})
