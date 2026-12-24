/**
 * Module builder 2. dilim: module:validate (Mimari Kitapçık 5.7), make:command/query yer tutucusu,
 * durum makinesi tanımı.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { FieldSpecError, parseFields } from '../src/fields.ts'
import { run, validateModule } from '../src/index.ts'
import { parseMachine } from '../src/machine.ts'

const ROOT = resolve(import.meta.dirname, '../../..')
const dirs: string[] = []
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

function workspace() {
  const dir = mkdtempSync(join(ROOT, 'var', 'cli-slice2-'))
  dirs.push(dir)
  const lines: string[] = []
  const atlas = (...argv: string[]) => run(argv, { cwd: dir, out: (l) => lines.push(l), err: (l) => lines.push(l) })
  return { dir, lines, atlas }
}

const write = (dir: string, path: string, content: string) => {
  mkdirSync(join(dir, path, '..'), { recursive: true })
  writeFileSync(join(dir, path), content)
}

describe('module:validate', () => {
  it('depodaki bütün modüller kontrol listesinden geçer', () => {
    for (const id of ['base', 'contacts', 'product', 'sales', 'example']) {
      const report = validateModule(id, { root: ROOT })
      expect(report.errors, `${id}: ${JSON.stringify(report.checks.flatMap((c) => c.findings))}`).toBe(0)
    }
  })

  it('bozuk modülde her maddeyi ayrı ayrı yakalar ve 2 ile çıkar', () => {
    const { dir, lines, atlas } = workspace()
    write(dir, 'addons/other/module.json', JSON.stringify({ id: 'other' }))
    write(dir, 'addons/other/package.json', JSON.stringify({ name: '@atlas/addon-other' }))
    write(
      dir,
      'addons/other/contracts/index.ts',
      "import { defineQuery } from '@atlas/sdk'\nexport const X = defineQuery('other.get-thing.v1')\n"
    )
    write(
      dir,
      'addons/bad/module.json',
      JSON.stringify({
        id: 'bad',
        name: 'Bozuk',
        version: '1.0.0',
        entry: './index.ts',
        trust: 'internal',
        platform: { core: '^1.0.0', sdk: '^1.0.0' },
        dependencies: { required: {}, optional: {} },
        capabilities: [],
        data: { tablePrefix: 'bad_', tables: [{ name: 'bad_items', scope: 'company' }] },
        permissions: ['bad.item.read'],
      })
    )
    write(dir, 'addons/bad/index.ts', 'export default {}\n')
    write(
      dir,
      'addons/bad/package.json',
      JSON.stringify({ name: '@atlas/addon-bad', dependencies: { 'declared-lib': '^1.0.0' } })
    )
    write(
      dir,
      'addons/bad/infrastructure/migrations/0001_create.sql',
      'CREATE TABLE bad_items (id TEXT PRIMARY KEY, company_id TEXT, name TEXT);\nCREATE TABLE bad_extra (id TEXT);\nUPDATE base_users SET name = name;\n'
    )
    write(
      dir,
      'addons/bad/contracts/index.ts',
      "import { defineCommand } from '@atlas/sdk'\nexport const A = defineCommand('bad.do-it.v1')\nexport const B = defineCommand('other.get-thing.v1')\n"
    )
    write(
      dir,
      'addons/bad/application/handlers.ts',
      [
        "import { A } from '../contracts/index.ts'",
        "import { helper } from '../../other/application/helper.ts'",
        "import { X } from '@atlas/addon-other/contracts'",
        "import { secret } from '@atlas/addon-other/application/secret.ts'",
        "import { db } from '@atlas/core-data'",
        "import { declared } from 'declared-lib'",
        "import { missing } from 'missing-lib/sub'",
        'export const open = {',
        '  command: A,',
        '  async handle() {',
        '    return { access: true }',
        '  },',
        '}',
        'export const guarded = {',
        '  command: A,',
        "  access: { permission: 'bad.item.read' },",
        '}',
        'void helper; void X; void secret; void db; void declared; void missing',
      ].join('\n')
    )
    write(
      dir,
      'addons/bad/registration/permissions.ts',
      "export function r(permissions: { define(n: string, o: object): void }) {\n  permissions.define('bad.item.read', { label: 'x' })\n  permissions.define('bad.item.write', { label: 'y' })\n}\n"
    )
    expect(atlas('module:validate', 'bad')).toBe(2)
    const report = validateModule('bad', { root: dir })
    const messages = (id: string) =>
      report.checks
        .find((c) => c.id === id)!
        .findings.filter((f) => f.severity === 'error')
        .map((f) => f.message)
    expect(messages('entry')).toEqual([expect.stringContaining('defineModule')])
    expect(messages('tables')).toEqual(
      expect.arrayContaining([
        expect.stringContaining('manifestte bildirilmemiş tablo: bad_extra'),
        expect.stringContaining('tablosuna dokunuyor: base_users'),
      ])
    )
    expect(messages('company')).toEqual(
      expect.arrayContaining([
        'bad_items: company_id NOT NULL kolonu yok',
        'bad_items: company_id ile başlayan indeks yok',
      ])
    )
    expect(messages('names')).toEqual(
      expect.arrayContaining([
        expect.stringContaining('kodda tanımlı izin manifestte yok: bad.item.write'),
        expect.stringContaining('modül ad alanında değil: other.get-thing.v1'),
        expect.stringContaining('"other" modülüyle çakışan ad'),
      ])
    )
    expect(messages('imports')).toEqual(
      expect.arrayContaining([
        expect.stringContaining('göreli yolla erişiliyor'),
        expect.stringContaining('module.json bağımlılıklarında yok'),
        expect.stringContaining('yalnızca contracts import edilebilir'),
        expect.stringContaining('@atlas/core-data paketini import edemez'),
      ])
    )
    // Üçüncü taraf paket yalnızca package.json'da bildirilmemişse uyarı verir.
    const warnings = report.checks.find((c) => c.id === 'imports')!.findings.filter((f) => f.severity === 'warning')
    expect(warnings.map((f) => f.message)).toEqual([expect.stringContaining('missing-lib')])
    expect(messages('access')).toHaveLength(1)
    expect(messages('access')[0]).toContain('command işleyicisi access bildirmiyor')
    expect(lines.join('\n')).toMatch(/\d+ hata/)

    // --json: ayrıştırılabilir rapor
    lines.length = 0
    expect(atlas('module:validate', 'bad', '--json')).toBe(2)
    const json = JSON.parse(lines[0]!) as { ok: boolean; modules: Array<{ module: string; errors: number }> }
    expect(json.ok).toBe(false)
    expect(json.modules[0]!.errors).toBe(report.errors)
  })
})

describe('make:command ve make:query', () => {
  it('iş kuralı yerine derlenmeyen yer tutucu bırakır; başka tip hatası yoktur', () => {
    const { dir, atlas } = workspace()
    expect(atlas('module:new', 'depo')).toBe(0)
    expect(
      atlas(
        'make:command',
        'depo',
        'close-period',
        '--fields',
        'id:text!=Kayıt,amount:money=Tutar',
        '--permission',
        'period.close',
        '--label',
        'Dönemi kapat'
      )
    ).toBe(0)
    expect(atlas('make:query', 'depo', 'stock-summary', '--public')).toBe(0)
    expect(atlas('make:command', 'depo', 'x', '--public', '--permission', 'a.b')).toBe(2)
    expect(atlas('module:validate', 'depo', '--strict')).toBe(0)
    writeFileSync(
      join(dir, 'typecheck.json'),
      JSON.stringify({
        extends: join(ROOT, 'tsconfig.base.json'),
        include: ['addons/**/*.ts'],
        compilerOptions: { noEmit: true },
      })
    )
    const tsc = spawnSync(process.execPath, [join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', 'typecheck.json'], {
      cwd: dir,
      encoding: 'utf8',
    })
    const errors = tsc.stdout.trim().split('\n')
    expect(errors).toHaveLength(2)
    for (const e of errors) expect(e).toMatch(/error TS2304: Cannot find name 'IS_KURALI_YAZILMADI'/)
    expect(errors.join('\n')).toContain('application/commands/close-period.ts')
    expect(errors.join('\n')).toContain('application/queries/stock-summary.ts')
  }, 120_000)
})

describe('durum makinesi tanımı', () => {
  it('durumları, etiketleri ve çok kaynaklı geçişleri okur', () => {
    const m = parseMachine(
      'draft=Taslak,done=Tamam,cancelled=İptal',
      'finish=Bitir:draft>done,cancel:draft|done>cancelled'
    )
    expect(m.initial).toBe('draft')
    expect(m.transitions).toEqual([
      { id: 'finish', label: 'Bitir', from: ['draft'], to: 'done' },
      { id: 'cancel', label: 'cancel', from: ['draft', 'done'], to: 'cancelled' },
    ])
  })

  it('@Grup düğmenin işlem bölmesi başlığını belirler', () => {
    const [t] = parseMachine('draft,done', 'finish=Bitir@Onay:draft>done').transitions
    expect(t).toMatchObject({ label: 'Bitir', group: 'Onay' })
  })

  it('hatalı tanımları açıklamayla reddeder', () => {
    const bad = (s: string, t: string) => () => parseMachine(s, t)
    expect(bad('draft', 'x:draft>draft')).toThrow(FieldSpecError)
    expect(bad('draft,done', 'go:draft>missing')).toThrow(/bilinmeyen durum "missing"/)
    expect(bad('draft,done', 'delete:draft>done')).toThrow(/ayrılmış/)
    expect(bad('draft,done,lost', 'go:draft>done')).toThrow(/"lost" durumuna başlangıçtan/)
    expect(bad('draft,done', 'go:draft>done,go:done>draft')).toThrow(/iki kez/)
    expect(bad('draft,done', 'go:draft')).toThrow(/biçiminde/)
  })
})

describe('seçim listesi ve kayıt bağlantısı alanları', () => {
  it('seçenekleri ve hedefi parantezden okur; etiketteki virgül ve parantez alanı bölmez', () => {
    const [kind, partner, size] = parseFields(
      'kind:select(std=Standart|cold=Soğuk (0-4, nemli)|x)!=Tür (depo),partnerId:relation(contacts.partner)=Cari,size:decimal=Boy (en, m)'
    )
    expect(kind).toMatchObject({
      type: 'select',
      required: true,
      label: 'Tür (depo)',
      options: [
        { value: 'std', label: 'Standart' },
        { value: 'cold', label: 'Soğuk (0-4, nemli)' },
        { value: 'x', label: 'x' },
      ],
    })
    expect(partner).toMatchObject({ required: false, label: 'Cari', target: { module: 'contacts', entity: 'partner' } })
    expect(size!.label).toBe('Boy (en, m)')
  })

  it('hatalı tanımı açıklamayla reddeder', () => {
    const bad = (spec: string) => () => parseFields(spec)
    expect(bad('k:select')).toThrow(/en az iki seçenek/)
    expect(bad('k:select(a|a)')).toThrow(/iki kez/)
    expect(bad('k:select(a b|c)')).toThrow(/seçenek değeri/)
    expect(bad('k:relation')).toThrow(/hedef kayıt gerekli/)
    expect(bad('k:text(a)')).toThrow(/parantez almaz/)
    expect(bad('k:select(a|b')).toThrow(/parantez kapanmamış/)
  })

  it('hedefi depodaki modüllerin sözleşmesinden çözer; çözülemeyeni ve döngüyü reddeder', () => {
    const lines: string[] = []
    const plan = (module: string, target: string) => {
      lines.length = 0
      const io = { cwd: ROOT, out: (l: string) => lines.push(l), err: (l: string) => lines.push(l) }
      const code = run(
        ['make:entity', module, 'relation-probe', '--fields', `name:text!=Ad,refId:relation(${target})`, '--dry-run'],
        io
      )
      return { code, text: lines.join('\n') }
    }
    expect(plan('purchase', 'contacts.partner')).toMatchObject({ code: 0 })
    expect(plan('purchase', 'stock.warehouse').text).toContain('isteğe bağlı bağımlılık')
    expect(plan('stock', 'warehouse')).toMatchObject({ code: 0 })
    expect(plan('purchase', 'shelf').text).toContain('liste sorgusu bulunamadı')
    expect(plan('purchase', 'contacts.partner-group').text).toContain('GetPartnerGroup sorgusu yok')
    expect(plan('stock', 'purchase.agreement').text).toContain('döngü kurar')
  })
})
