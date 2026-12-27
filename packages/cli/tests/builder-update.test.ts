/** Module builder 3. dilim: üretilmiş kaydı ve ayarları değiştirme, birleştirme, önizleme. */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  diffLines,
  makeEntityFrom,
  makeSettingsFrom,
  moduleNew,
  readDefinition,
  updateEntityFrom,
  updateSettingsFrom,
  type EntityDefinition,
} from '../src/index.ts'
import { merge3, replaceBlock } from '../src/merge.ts'

const VAR = join(resolve(import.meta.dirname, '../../..'), 'var')
const dirs: string[] = []
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

const TOPIC: EntityDefinition = {
  version: 1,
  name: 'topic',
  label: 'Konu',
  pluralLabel: 'Konular',
  fields: [
    { name: 'code', type: 'code', required: true, label: 'Kod' },
    { name: 'name', type: 'text', required: true, label: 'Ad' },
    { name: 'kind', type: 'select', required: true, options: [{ value: 'a' }, { value: 'b' }] },
  ],
}

function workspace(definition = TOPIC) {
  mkdirSync(VAR, { recursive: true })
  const root = mkdtempSync(join(VAR, 'cli-update-'))
  dirs.push(root)
  moduleNew({ root, id: 'servis', name: 'Servis' }).apply()
  makeEntityFrom({ root, module: 'servis', definition }).apply()
  const at = (path: string) => join(root, 'addons/servis', path)
  const read = (path: string) => readFileSync(at(path), 'utf8')
  const saved = () => readDefinition(read(`builder/${definition.name}.json`))
  const update = (next: Partial<EntityDefinition>, backfill = {}) =>
    updateEntityFrom({ root, module: 'servis', definition: { ...saved(), ...next }, backfill })
  return { root, at, read, saved, update }
}

describe('merge3', () => {
  it('elle eklenen satırı korur, builder değişikliğini uygular', () => {
    expect(merge3('a\nb\nc\nd', 'a\nkural\nb\nc\nd', 'a\nb\nc\nyeni\nd')).toEqual({
      text: 'a\nkural\nb\nc\nyeni\nd',
      conflicts: [],
    })
  })
  it('aynı yere iki ekleme ikisini de tutar; aynı satır değişmişse çakışmadır', () => {
    expect(merge3('a\nb', 'a\nx\nb', 'a\ny\nb').text).toBe('a\nx\ny\nb')
    const clash = merge3('a\nb\nc', 'a\nB1\nc', 'a\nB2\nc')
    expect(clash.conflicts).toEqual([{ ours: 'B1', theirs: 'B2' }])
    expect(clash.text).toContain('<<<<<<<')
  })
  it('dosyanın CRLF satır sonunu korur', () => {
    expect(merge3('a\nb', 'a\r\nb', 'a\nc\nb').text).toBe('a\r\nc\r\nb')
  })
})

describe('replaceBlock', () => {
  const insert = (t: string) => `${t}!`
  it('bütün duran bloğu girintisiyle değiştirir', () => {
    expect(replaceBlock('x\n  a\n  b\ny', ['a', 'b'], ['a', 'c', 'b'], insert)).toBe('x\n  a\n  c\n  b\ny')
  })
  it('araya elle satır girmişse satır satır taşır, değiştirilmiş satırı bildirir', () => {
    expect(replaceBlock('  a1\n  elle\n  b1', ['a1', 'b1'], ['a1', 'yeni', 'b2'], insert)).toBe(
      '  a1\n  elle\n  yeni\n  b2'
    )
    expect(() => replaceBlock('a1\nbozuk', ['a1', 'b1'], ['a1', 'b2'], insert)).toThrow('elle değiştirilmiş')
  })
})

describe('updateEntityFrom', () => {
  it('değişmeyen tanımda hiçbir dosya değişmez', () => {
    const { update } = workspace()
    expect(update({}).preview()).toEqual([])
  })

  it('güncellenen kod, aynı tanımdan sıfırdan üretilenle aynıdır', () => {
    const w = workspace()
    const next: EntityDefinition = {
      ...w.saved(),
      pluralLabel: 'Konu başlıkları',
      fields: [
        ...w.saved().fields,
        { name: 'no', type: 'number', pattern: 'K-{SEQ:4}' },
        { name: 'parentId', type: 'relation', target: 'topic' },
        { name: 'price', type: 'money', required: true, default: '5' },
      ],
      states: [{ id: 'open' }, { id: 'closed' }],
      transitions: [{ id: 'close', from: ['open'], to: 'closed' }],
      seeds: [{ code: 'X', name: 'Örnek', kind: 'a', price: '1' }],
    }
    w.update(next).apply()
    const fresh = workspace(next)
    const files = readdirSync(w.at('.'), { recursive: true, encoding: 'utf8' }).filter((f) => /\.(ts|edge|json)$/.test(f))
    expect(files.length).toBeGreaterThan(20)
    for (const f of files) {
      // İzin sırası (manifest) ve numara serisi importu dışında birebir aynı olmalı
      const lines = (text: string) => text.split('\n').sort()
      expect(lines(w.read(f)), f).toEqual(lines(fresh.read(f)))
    }
    const sql = w.read('infrastructure/migrations/0002_update_servis_topics.sql')
    expect(sql).toContain("ADD COLUMN price TEXT NOT NULL DEFAULT '5'")
    expect(sql).toContain('ADD COLUMN parent_id TEXT REFERENCES servis_topics (id)')
    expect(sql).toContain("(company_id, no) WHERE no <> ''")
    expect(sql).toContain("ADD COLUMN status TEXT NOT NULL DEFAULT 'open'")
    // "defaults" rotası "/:id" rotasından önce kalmalı
    const routes = w.read('presentation/http/routes.ts')
    expect(routes.indexOf('/topics/defaults')).toBeLessThan(routes.indexOf("'/topics/:id'"))
  })

  it('elle eklenen iş kuralı korunur; çakışan satır yazılmadan bildirilir', () => {
    const w = workspace()
    const file = 'application/topic.ts'
    const rule = "      if (input.name === 'yasak') throw new ConflictError('Bu ad kullanılamaz.')"
    writeFileSync(w.at(file), w.read(file).replace('      const now = ctx', `${rule}\n      const now = ctx`))
    w.update({ fields: [...w.saved().fields, { name: 'note', type: 'textarea' }] }).apply()
    expect(w.read(file)).toContain(rule.replace(/'Bu ad kullanılamaz\.'/, "__('Bu ad kullanılamaz.')"))
    expect(w.read(file)).toContain("r.text('note'")

    const view = 'resources/views/topics/index.edge'
    writeFileSync(w.at(view), w.read(view).replace('>Ad</th>', '>Konu adı</th>'))
    const fields = w.saved().fields.map((f) => (f.name === 'name' ? { ...f, label: 'Başlık' } : f))
    const plan = w.update({ fields })
    expect(plan.preview().find((f) => f.path.endsWith('index.edge'))!.conflicts).toHaveLength(1)
    expect(() => plan.apply()).toThrow('çakışıyor')
    expect(w.saved().fields[1]!.label).toBe('Ad')
    plan.apply({ allowConflicts: true })
    expect(w.read(view)).toContain('>>>>>>> builder')
  })

  it('veri kaybettirecek değişikliği reddeder', () => {
    const w = workspace()
    const [code, name, kind] = w.saved().fields
    const bad = (next: Partial<EntityDefinition>, backfill = {}) => () => w.update(next, backfill).preview()
    expect(bad({ fields: [code!, name!] })).toThrow('kaldırılamaz')
    expect(bad({ fields: [code!, { ...name!, type: 'int' }, kind!] })).toThrow('türü sonradan değiştirilemez')
    expect(bad({ fields: [code!, name!, { ...kind!, options: [{ value: 'a' }, { value: 'c' }] }] })).toThrow('kaldırılamaz')
    expect(bad({ fields: [code!, name!, kind!, { name: 'n', type: 'int', required: true }] })).toThrow('mevcut kayıtlara')
    expect(bad({ fields: [code!, name!, kind!, { name: 'n', type: 'int' }] }, { n: 'x' })).toThrow('tam sayı')
    expect(bad({ fields: [code!, name!, kind!, { name: 'p', type: 'relation', target: 'topic', required: true }] })).toThrow(
      'isteğe bağlı'
    )
    expect(bad({ plural: 'baska' })).toThrow('çoğul ad')
    expect(bad({ name: 'yok' })).toThrow('tanım dosyası yok')
  })

  it('etiketten koda çıkılamaz', () => {
    const w = workspace()
    for (const label of ['{{ x }}', '<script>', 'a */ b', 'a\nb'])
      expect(() => w.update({ label }).preview(), label).toThrow('etiket uygun değil')
    expect(() => w.update({ icon: "x'" }).preview()).toThrow('simge')
  })
})

describe('updateSettingsFrom', () => {
  it('ayara alan ekler; mevcut satır varsayılanı alır', () => {
    const { root, read } = workspace()
    const fields = [{ name: 'auto', type: 'bool', default: 'true' }]
    makeSettingsFrom({ root, module: 'servis', definition: { version: 1, fields } }).apply()
    updateSettingsFrom({
      root,
      module: 'servis',
      definition: { version: 1, label: 'Parametreler', fields: [...fields, { name: 'limit', type: 'money', required: true, default: '10' }] },
    }).apply()
    expect(read('infrastructure/migrations/0003_update_servis_settings.sql')).toContain(
      "ADD COLUMN limit_value TEXT NOT NULL DEFAULT '10'"
    )
    expect(read('registration/navigation.ts')).toContain("label: 'Parametreler'")
    expect(read('registration/navigation.ts')).not.toContain('Servis ayarları')
  })
})

describe('durum kuralları', () => {
  const fields: EntityDefinition['fields'] = [...TOPIC.fields, { name: 'reason', type: 'textarea', label: 'Neden' }, { name: 'open', type: 'bool' }]
  const states = [{ id: 'new', label: 'Yeni' }, { id: 'active', label: 'Etkin' }, { id: 'closed', label: 'Kapalı' }]
  const step = (requireFields?: string[]) => [
    { id: 'start', from: ['new'], to: 'active' },
    { id: 'close', from: ['active'], to: 'closed', ...(requireFields ? { requireFields } : {}) },
  ]

  it('kullanılmayınca üretilen koda girmez; sonradan eklenince yalnız uygulama ve sözleşme değişir', () => {
    const w = workspace({ ...TOPIC, fields, states, transitions: step() })
    const before = w.read('application/topic.ts')
    expect(before).not.toMatch(/REQUIRED|editable|assertDeletable/)
    const plan = w.update({ states: states.with(1, { ...states[1]!, editable: true } as (typeof states)[number]), transitions: step(['reason']) })
    plan.apply()
    const after = w.read('application/topic.ts')
    expect(after).toContain("'close': [['reason', 'Neden']]")
    expect(after).toContain('assertDeletable(row)')
    expect(w.read('contracts/topic.ts')).toContain("editable: ['new', 'active']")
  })

  it('rozet rengi ve yan durum sözleşmeye yazılır; geçersizi reddedilir', () => {
    const w = workspace({ ...TOPIC, fields, states: states.with(2, { ...states[2]!, tone: 'danger', aside: true } as (typeof states)[number]), transitions: step() })
    expect(w.read('contracts/topic.ts')).toContain("{ id: 'closed', label: 'Kapalı', tone: 'danger', aside: true }")
    expect(w.read('presentation/http/controllers/topic.controller.ts')).toContain('processSteps(TopicMachine, record.status)')
    const bad = (i: number, over: object) => () => workspace({ ...TOPIC, fields, states: states.with(i, { ...states[i]!, ...over } as (typeof states)[number]), transitions: step() })
    expect(bad(1, { tone: 'mor' })).toThrow(/durum rengi/)
    expect(bad(0, { aside: true })).toThrow(/ilk durum yan durum olamaz/)
  })

  it('evet/hayır alanı komutta verilmezse varsayılanını alır', () => {
    const withDefault = (value?: string) => [...TOPIC.fields, { name: 'live', type: 'bool' as const, label: 'Etkin', ...(value ? { default: value } : {}) }]
    expect(workspace({ ...TOPIC, fields: withDefault('true') }).read('application/topic.ts')).toContain("r.bool('live') ?? true")
    expect(workspace({ ...TOPIC, fields: withDefault() }).read('application/topic.ts')).toContain("r.bool('live') ?? false")
  })

  it('evet/hayır alanı ve olmayan alan zorunlu tutulamaz', () => {
    for (const name of ['open', 'yok'])
      expect(() => workspace({ ...TOPIC, fields, states, transitions: step([name]) })).toThrow(/zorunlu tutulabilen bir alan değil/)
  })
})

describe('diffLines', () => {
  it('değişikliği çevresiyle gösterir, uzağı atlar', () => {
    const before = Array.from({ length: 20 }, (_, i) => `s${i}`)
    const after = before.with(10, 'yeni')
    const marks = diffLines(before.join('\n'), after.join('\n'), 1).map((l) => l.mark + l.text)
    expect(marks).toEqual(['…', ' s9', '-s10', '+yeni', ' s11', '…'])
  })
})
