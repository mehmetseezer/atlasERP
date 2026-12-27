/** Çeviri araçları (ADR-0064): kodu işaretleme, katalog önerileri ve üretilen modülün dil dosyaları. */
import { mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { makeEntityFrom, makeProgram, makeTranslationsFrom, moduleNew, moduleTranslations, PROGRAM_TEMPLATES, updateEntityFrom, type EntityDefinition } from '../src/index.ts'
import { checkCatalogs } from '../src/i18n/catalog.ts'
import { placeholderError } from '../src/i18n/module_catalog.ts'
import { errorTexts, markSource } from '../src/i18n/mark.ts'
import { phraseBook, suggestion } from '../src/i18n/phrases.ts'

const REPO = resolve(import.meta.dirname, '../../..')
const dirs: string[] = []
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})
const root = () => {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-i18n-'))
  dirs.push(dir)
  mkdirSync(join(dir, 'addons'))
  return dir
}
const mark = (source: string, path = 'addons/x/presentation/http/controllers/a.controller.ts') => markSource(source, { path })

describe('markSource', () => {
  it('biçim işlevini kullanan kodda içe aktarmayı ekler; tanımlı ya da alınmış adı yinelemez', () => {
    const { text } = mark("export const f = (d: string, n: string) => [dateText(d), decimalText(n)]\nexport const csv = decimalText\n")
    expect(text).toContain("import { dateText, decimalText } from '@atlas/kernel'")
    expect(mark(text).text).toBe(text)
    const own = 'const dateText = (d: string) => d\nexport const f = (d: string) => dateText(d)\n'
    expect(mark(own).text).toBe(own)
  })
  it('istek sırasında kurulan metni __ ile, modül sabitini translated ile bağlar; ikinci çalıştırma değiştirmez', () => {
    const { text, messages } = mark("const L = { draft: 'Taslak', id: 'draft' }\nexport const f = (n: number) => ({ title: 'Kayıtlar', text: `${n} kayıt bulundu` })\n")
    expect(text).toContain("translated({ draft: 'Taslak', id: 'draft' })")
    expect(text).toContain("title: __('Kayıtlar')")
    expect(text).toMatch(/__\('\{n\w*\} kayıt bulundu', \{ n|__\('\{value\} kayıt bulundu', \{ value: n \}\)/)
    expect(text).toContain("import { __, translated } from '@atlas/kernel'")
    expect(messages).toEqual(expect.arrayContaining(['Taslak', 'Kayıtlar']))
    expect(mark(text).text).toBe(text)
  })
  it('karşılaştırılan değere, günlüğe ve anahtara dokunmaz; saklanan metin kaynak dilde kalır', () => {
    const kept = "export function f(a: string) {\n  if (a === 'Taslak') console.log('Günlük satırı')\n}\n"
    expect(mark(kept).text).toBe(kept)
    expect(mark("export const f = (ctx: any) => ctx.activity.note('x', 'Kayıt onaylandı')\n").text).toContain("sourceText('Kayıt onaylandı')")
    expect(mark("export const f = (c: any) => c.dispatch(BaseRequestApproval, { title: 'Masraf talebi' })\n").text).toContain("title: sourceText('Masraf talebi')")
  })
  it('üreteç hatalarının metinlerini kalıbıyla toplar', () => {
    expect(errorTexts("throw new PlanError(`\"${name}\": alan bulunamadı`)\nconst code = 'Üretilen metin yazılır'")).toEqual(['"{name}": alan bulunamadı'])
  })
})

describe('cümle kitabı', () => {
  const book = phraseBook('en')
  const known = (text: string) => ({ Cihaz: 'Device', Cihazlar: 'Devices', DÖF: 'CAPA' })[text]
  it('addan türeyen cümleyi adın çevirisiyle kurar', () => {
    expect(suggestion(book, 'Yeni cihaz kaydı aç', known)).toBe('Create device records')
    expect(suggestion(book, 'Cihaz bulunamadı.', known)).toBe('The device was not found.')
    expect(suggestion(book, 'Cihazlar kayıtlarını görüntüle', known)).toBe('View devices')
    expect(suggestion(book, 'Yeni DÖF', known)).toBe('New CAPA')
  })
  it('ad çevrilmemişse yarım cümle önermez', () => {
    expect(suggestion(book, 'Yeni gezegen kaydı aç', known)).toBeUndefined()
  })
  it('kitabın çevirileri aynı yer tutucuları taşır', () => {
    const entries = Object.entries(JSON.parse(readFileSync(join(REPO, 'packages/cli/i18n/en.json'), 'utf8')) as Record<string, string>)
    expect(entries.map(([source, target]) => (target ? placeholderError(source, target) : `boş: ${source}`)).filter(Boolean)).toEqual([])
  })
})

const PLANET: EntityDefinition = {
  version: 1,
  name: 'planet',
  label: 'Gezegen',
  pluralLabel: 'Gezegenler',
  fields: [
    { name: 'code', type: 'code', required: true, label: 'Kod' },
    { name: 'orbit', type: 'text', required: true, label: 'Yörünge' },
  ],
}

describe('üretilen modül', () => {
  const build = () => {
    const at = root()
    moduleNew({ root: at, id: 'uzay', name: 'Uzay' }).apply()
    makeEntityFrom({ root: at, module: 'uzay', definition: PLANET }).apply()
    const dir = join(at, 'addons/uzay')
    const read = (path: string) => readFileSync(join(dir, path), 'utf8')
    const entries = () => JSON.parse(read('i18n/en.json')) as Record<string, string>
    return { at, dir, read, entries }
  }

  it('metinleri çeviriye bağlıdır; dil dosyası üretilir ve ortak metinleri yinelemez', () => {
    const m = build()
    expect(m.read('application/planet.ts')).toContain("__('Gezegen bulunamadı.')")
    const entries = m.entries()
    expect(entries).toHaveProperty('Gezegen', '')
    expect(entries).toHaveProperty('Yörünge', '')
    expect(entries).not.toHaveProperty('Kaydet')
    for (const file of readdirSync(m.dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts') && !/tests|migrations/.test(f)))
      expect(markSource(m.read(file), { path: file }).text, file).toBe(m.read(file))
  })

  it('ad çevrilince türeyen cümleler dolar; ad değişince onlar da yenilenir, elle yazılan kalır', () => {
    const m = build()
    const save = (en: Record<string, string>) => makeTranslationsFrom({ root: m.at, addons: 'addons', module: 'uzay', translations: { en } }).apply()
    save({ Gezegen: 'Planet', Gezegenler: 'Planets', 'Gezegen kaydını sil': 'Remove planets' })
    expect(m.entries()).toMatchObject({ 'Yeni gezegen kaydı aç': 'Create planet records', 'Gezegen bulunamadı.': 'The planet was not found.', 'Gezegen kaydını sil': 'Remove planets' })
    save({ Gezegen: 'World' })
    expect(m.entries()).toMatchObject({ 'Yeni gezegen kaydı aç': 'Create world records', 'Gezegen kaydını sil': 'Remove planets' })
  })

  it('kayıt değişince yeni metin eklenir, kullanılmayan silinir, çeviriler kalır', () => {
    const m = build()
    makeTranslationsFrom({ root: m.at, addons: 'addons', module: 'uzay', translations: { en: { Yörünge: 'Orbit' } } }).apply()
    const fields = [...PLANET.fields, { name: 'mass', type: 'text', label: 'Kütlesi' } as const]
    updateEntityFrom({ root: m.at, module: 'uzay', definition: { ...PLANET, label: 'Gök cismi', fields } }).apply()
    const entries = m.entries()
    expect(entries).toMatchObject({ Yörünge: 'Orbit', Kütlesi: '', 'Gök cismi': '' })
    expect(entries).not.toHaveProperty('Gezegen')
  })

  it('bilinmeyen metni, dili ve bozuk yer tutucuyu reddeder', () => {
    const m = build()
    const save = (translations: Record<string, unknown>) => () => makeTranslationsFrom({ root: m.at, addons: 'addons', module: 'uzay', translations })
    expect(save({ xx: {} })).toThrow(/tanımlı değil/)
    expect(save({ en: { 'Olmayan metin': 'x' } })).toThrow(/bu modülün metni değil/)
    expect(save({ en: { Gezegen: 'Planet {name}' } })).toThrow(/yer tutucu/)
  })

  it('hazır programlar iki dilde üretilir', () => {
    const at = root()
    for (const name of readdirSync(join(REPO, 'addons'))) symlinkSync(join(REPO, 'addons', name), join(at, 'addons', name))
    const missing: string[] = []
    for (const t of PROGRAM_TEMPLATES) {
      makeProgram({ root: at, program: { module: { id: t.id, name: t.name, description: t.description }, entities: t.entities, overview: true } }).apply()
      missing.push(...moduleTranslations(join(at, 'addons', t.id), 'en').filter((x) => !x.target).map((x) => `${t.id}: ${x.source}`))
    }
    expect(missing).toEqual([])
  }, 60_000)
})

describe('depo', () => {
  it('bütün metinler çeviriye bağlı ve bütün dillerde çevrilidir', () => {
    expect(checkCatalogs(REPO)).toEqual([])
  }, 60_000)
})
