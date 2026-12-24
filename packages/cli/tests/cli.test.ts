/** atlas CLI birim testleri: alan tanımı, adlandırma, işaretçiye ekleme, deneme modu. */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { checkDefinition, moduleIcon, parseFields, readDefinition, run } from '../src/index.ts'
import { column, pascal, plural } from '../src/naming.ts'
import { moduleLayout } from '../src/generators/entity.ts'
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

describe('kayıt alanları: numara, varsayılan, kolon adı', () => {
  const record = (spec: string) => parseFields(spec, { record: true })

  it('numara biçimini ve varsayılan değeri okur', () => {
    expect(record('no:number(TL-{YYYY}-{SEQ:5})=No,active:bool~true=Etkin,on:date~today')).toMatchObject([
      { name: 'no', type: 'number', required: true, pattern: 'TL-{YYYY}-{SEQ:5}' },
      { name: 'active', default: 'true', label: 'Etkin' },
      { name: 'on', default: 'today' },
    ])
  })

  it('komut girdisinde numara ve varsayılan kabul etmez', () => {
    expect(() => parseFields('no:number({SEQ:5}),a:text')).toThrow(/yalnızca kayıt türü/)
    expect(() => parseFields('a:text~x')).toThrow(/yalnızca kayıt türü/)
  })

  it('SQL sözcüğüyle çakışan alanın kolonunu değiştirir, çakışan kolonu reddeder', () => {
    expect(record('limit:money=Sınır,order:int=Sıra').map((f) => f.column)).toEqual(['limit_value', 'order_value'])
    expect(() => record('limit:money,limitValue:money')).toThrow(/kolon adı/)
  })
})

describe('tanım dosyası', () => {
  const base = {
    version: 1,
    name: 'unit',
    fields: [
      { name: 'code', type: 'code', required: true },
      { name: 'days', type: 'int' },
    ],
  }
  const check = (extra: object) => checkDefinition(readDefinition(JSON.stringify({ ...base, ...extra })))

  it('hazır kayıtları alan kurallarıyla denetler', () => {
    expect(check({ seeds: [{ code: 'KG', days: '2' }] }).seeds).toEqual([{ code: 'KG', days: '2' }])
    expect(() => check({ seeds: [{ code: 'KG' }, { code: 'KG' }] })).toThrow(/iki kez/)
    expect(() => check({ seeds: [{ days: '2' }] })).toThrow(/"code" alanı eksik/)
    expect(() => check({ seeds: [{ code: 'KG', days: 'iki' }] })).toThrow(/uygun değil/)
    expect(() => check({ seeds: [{ code: 'KG', renk: 'x' }] })).toThrow(/"renk" alanı yok/)
    expect(() => check({ fields: [{ name: 'a', type: 'text' }], seeds: [{ a: 'x' }] })).toThrow(/zorunlu bir code/)
  })

  it('biçim hatasının yerini söyler', () => {
    expect(() => readDefinition('{')).toThrow(/geçerli JSON değil/)
    expect(() => check({ version: 2 })).toThrow(/sürümü 2/)
    expect(() => check({ fields: [{ name: 'a', type: 'text', required: 'evet' }] })).toThrow(/fields\[0\]\.required/)
    expect(() => check({ states: [{ id: 'a' }, { id: 'b' }] })).toThrow(/birlikte/)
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

  it('module:new modülün klasörüne icon.svg çizer; --icon verilirse simge sınıfı kullanır', () => {
    dir = mkdtempSync(join(tmpdir(), 'atlas-cli-'))
    const lines: string[] = []
    const read = (path: string) => readFileSync(join(dir, 'addons', path), 'utf8')
    expect(run(['module:new', 'depo'], io(lines))).toBe(0)
    expect(read('depo/registration/navigation.ts')).toContain("icon: 'svg:depo'")
    expect(read('depo/icon.svg')).toMatch(/^<svg [^>]*viewBox="0 0 48 48"/)
    expect(run(['module:new', 'servis', '--icon-shape', 'knot', '--icon-color', 'red'], io(lines))).toBe(0)
    expect(read('servis/icon.svg')).toBe(moduleIcon('knot', 'red'))
    expect(run(['module:new', 'filo', '--icon', 'ti ti-box'], io(lines))).toBe(0)
    expect(read('filo/registration/navigation.ts')).toContain("icon: 'ti ti-box'")
    expect(existsSync(join(dir, 'addons/filo/icon.svg'))).toBe(false)
    expect(run(['module:new', 'kalite', '--icon-shape', 'toString'], io(lines))).toBe(2)
    expect(run(['module:new', 'kalite', '--icon-color', 'gold'], io(lines))).toBe(2)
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

describe('modül yerleşimi (make:entity)', () => {
  let dir = ''
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true })
  })
  const write = (path: string, content: string) => {
    mkdirSync(join(dir, path, '..'), { recursive: true })
    writeFileSync(join(dir, path), content)
  }

  it('module:new düzeni: application/tables.ts ve const t', () => {
    dir = mkdtempSync(join(tmpdir(), 'atlas-layout-'))
    write('application/tables.ts', '// atlas:table-types\n')
    write('index.ts', 'const t = depoTables(ctx.data)\n')
    expect(moduleLayout(dir, 'addons/depo')).toEqual({
      tableTypes: 'application/tables.ts',
      tablesType: expect.any(String),
      tables: 't',
    })
  })

  it('stok düzeni: işaretçili rows.ts ve deps nesnesindeki tablolar', () => {
    dir = mkdtempSync(join(tmpdir(), 'atlas-layout-'))
    write('application/rows.ts', 'export interface StockTables {\n  // atlas:table-types\n}\n')
    write('application/deps.ts', 'export interface StockDeps {}\n')
    write('index.ts', 'const deps: StockDeps = { t: stockTables(ctx.data), catalog: catalog(bus) }\n')
    expect(moduleLayout(dir, 'addons/stock')).toEqual({
      tableTypes: 'application/rows.ts',
      tablesType: 'StockTables',
      tables: 'deps.t',
    })
  })

  it('işaretçi ya da tablo bağlaması yoksa ne yapılacağını söyler', () => {
    dir = mkdtempSync(join(tmpdir(), 'atlas-layout-'))
    write('application/rows.ts', 'export interface XTables {}\n')
    write('index.ts', 'const t = xTables(ctx.data)\n')
    expect(() => moduleLayout(dir, 'addons/x')).toThrow(/atlas:table-types/)
    write('application/rows.ts', 'export interface XTables {\n  // atlas:table-types\n}\n')
    write('index.ts', 'export default {}\n')
    expect(() => moduleLayout(dir, 'addons/x')).toThrow(/xTables\(ctx\.data\)/)
  })
})
