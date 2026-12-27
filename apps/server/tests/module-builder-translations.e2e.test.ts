/** Modül Oluşturucu'nun dil desteği (ADR-0064): üretilen modülün dil dosyası, "Çeviriler" ekranı ve ekranların İngilizcesi. */
import { globSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ROOT = resolve(import.meta.dirname, '../../..')
const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const HOME = '/_dev/builder'

describe('Modül Oluşturucu çevirileri', () => {
  let tmp = ''
  let harness: HttpHarness
  let client: CookieClient

  const send = async (action: string, form: Record<string, string>) => {
    const r = await client.post(`${HOME}/${action}`, form, { accept: 'application/json' })
    return { status: r.status, body: JSON.parse(r.text) as { digest: string; files: Array<{ path: string }>; error?: { message: string } } }
  }
  const write = async (form: Record<string, string>) => {
    const { status, body } = await send('preview', form)
    expect(status, body.error?.message).toBe(200)
    const done = await send('apply', { ...form, digest: body.digest })
    expect(done.status, done.body.error?.message).toBe(200)
    return body.files.map((f) => f.path)
  }
  const entries = () => JSON.parse(readFileSync(join(tmp, 'addons/servis/i18n/en.json'), 'utf8')) as Record<string, string>
  const translate = (en: Record<string, string>) => ({ kind: 'translations', module: 'servis', mode: 'update', payload: JSON.stringify({ en }) })

  beforeAll(async () => {
    mkdirSync(join(ROOT, 'var'), { recursive: true })
    tmp = mkdtempSync(join(ROOT, 'var', 'builder-i18n-'))
    mkdirSync(join(tmp, 'addons'))
    harness = await startHttpApp({
      installModules: ['base'],
      env: { ATLAS_MODULE_BUILDER: 'true', ATLAS_ADDONS_PATH: `${join(tmp, 'addons')},${join(ROOT, 'addons')}` },
    })
    await harness.dispatch('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ltd' },
      admin: { name: 'Admin User', email: ADMIN.email, password: ADMIN.password },
    })
    client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    await client.get('/')
    await write({ kind: 'module', payload: JSON.stringify({ id: 'servis', name: 'Servis' }) })
    const definition = {
      version: 1,
      name: 'device',
      label: 'Alet',
      pluralLabel: 'Aletler',
      fields: [
        { name: 'code', type: 'code', required: true, label: 'Kod' },
        { name: 'brand', type: 'text', required: true, label: 'Üretici markası' },
      ],
    }
    await write({ kind: 'entity', module: 'servis', payload: JSON.stringify(definition) })
  }, 60_000)

  afterAll(async () => {
    await harness?.close()
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('üretilen modülün metinleri dil dosyasında çeviri bekler; ekran hepsini listeler', async () => {
    expect(entries()).toMatchObject({ Alet: '', 'Üretici markası': '' })
    const page = await client.get(`${HOME}/modules/servis/translations`)
    expect(page.status).toBe(200)
    expect(page.text).toContain('Üretici markası')
    expect((await client.get(`${HOME}/modules/servis`)).text).toContain(`${HOME}/modules/servis/translations`)
    expect((await client.get(`${HOME}/modules/yok/translations`)).status).toBe(404)
  })

  it('adın çevirisi kaydedilince türeyen cümleler dolar; yalnızca dil dosyası değişir', async () => {
    expect(await write(translate({ Alet: 'Tool', Aletler: 'Tools' }))).toEqual(['addons/servis/i18n/en.json'])
    expect(entries()).toMatchObject({ Alet: 'Tool', 'Alet bulunamadı.': 'The tool was not found.', 'Üretici markası': '' })
  })

  it('oluşturucunun ekranları ve hata iletileri de seçilen dildedir', async () => {
    await client.post('/account/locale', { locale: 'en' })
    const refused = await send('preview', translate({ Olmayan: 'x' }))
    expect(refused.status).toBe(422)
    expect(refused.body.error?.message).toBe('"Olmayan" is not a text of this module; reload the page')

    const platform = JSON.parse(readFileSync(join(ROOT, 'packages/ui/i18n/en.json'), 'utf8')) as Record<string, string>
    const paths = ['', '/programs', '/programs/new', '/modules', '/entities', '/flows', '/pages', '/queries', '/map', '/check', '/guide', '/new']
    const own = ['', '/settings', '/tours', '/entities/new', '/entities/device', '/pages/new', '/queries/new']
    // Modülün, kayıt türünün, alanın ve adımın tanımdaki adı oluşturucuda kaynak dilde görünür: düzenlenen metin odur.
    const named = new Set<string>()
    const collect = (value: unknown): void => {
      if (typeof value === 'string') named.add(value)
      else if (value && typeof value === 'object') Object.values(value).forEach(collect)
    }
    for (const file of globSync(['addons/*/module.json', 'addons/*/builder/*.json'], { cwd: ROOT })) collect(JSON.parse(readFileSync(join(ROOT, file), 'utf8')))
    const left: string[] = []
    const all = [...paths, ...own.map((p) => `/modules/servis${p}`)]
    const pages = await Promise.all(all.map((path) => client.get(`${HOME}${path}`)))
    pages.forEach((page, i) => {
      expect(page.status, all[i]).toBe(200)
      expect(page.text, all[i]).toContain('<html lang="en"')
      const html = page.text.replace(/<(script|style)[\s\S]*?<\/\1>/g, '')
      for (const m of html.matchAll(/>([^<>]+)</g)) {
        const text = m[1]!.replace(/\s+/g, ' ').trim()
        if (platform[text] && platform[text] !== text && !named.has(text)) left.push(`${all[i]}: ${text}`)
      }
    })
    expect(left).toEqual([])
  }, 60_000)
})
