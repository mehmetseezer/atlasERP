/** "Ayarlarım" sayfası (ADR-0065) ve "Çeviriler" ekranı gerçek tarayıcıda (ADR-0064). Tarayıcı seçimi: support/browser.ts */
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'
import { launch } from './support/browser.ts'

const ROOT = resolve(import.meta.dirname, '../../..')
const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const HOME = '/_dev/builder'
const browser = await launch()

describe.skipIf(!browser)('dil desteği · tarayıcı', () => {
  let tmp = ''
  let harness: HttpHarness
  let page: Page
  const errors: string[] = []
  const shot = async (name: string) => {
    if (!process.env.SHOTS) return
    await page.waitForTimeout(600)
    await page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) })
  }

  beforeAll(async () => {
    process.chdir(resolve(import.meta.dirname, '..'))
    mkdirSync(join(ROOT, 'var'), { recursive: true })
    tmp = mkdtempSync(join(ROOT, 'var', 'locale-ui-'))
    mkdirSync(join(tmp, 'addons'))
    harness = await startHttpApp({
      installModules: ['base'],
      env: { RATE_LIMIT_PER_MINUTE: '5000', ATLAS_MODULE_BUILDER: 'true', ATLAS_ADDONS_PATH: `${join(tmp, 'addons')},${join(ROOT, 'addons')}` },
    })
    await harness.dispatch('base.setup-installation.v1', { company: { code: 'ACME', legalName: 'Acme Ltd' }, admin: { name: 'Admin User', ...ADMIN } })
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    await client.get('/')
    const write = async (form: Record<string, string>) => {
      const { digest } = JSON.parse((await client.post(`${HOME}/preview`, form, { accept: 'application/json' })).text) as { digest: string }
      expect((await client.post(`${HOME}/apply`, { ...form, digest }, { accept: 'application/json' })).status).toBe(200)
    }
    await write({ kind: 'module', payload: JSON.stringify({ id: 'servis', name: 'Servis' }) })
    const fields = [{ name: 'brand', type: 'text', required: true, label: 'Üretici markası' }]
    await write({ kind: 'entity', module: 'servis', payload: JSON.stringify({ version: 1, name: 'device', label: 'Alet', pluralLabel: 'Aletler', fields }) })
    await client.post('/tours/seen', {})
    page = await browser!.newPage({ viewport: { width: 1300, height: 800 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1, baseURL: harness.baseUrl })
    page.setDefaultTimeout(15_000)
    // Yan yana çalışan test sunucuları Vite'ın canlı yenileme portunu paylaşamaz; bağlantı hatası sayfanın değildir.
    page.on('pageerror', (e) => void (e.message === 'WebSocket closed without opened.' || errors.push(e.message)))
    await page.goto('/')
    await page.fill('input[name=email]', ADMIN.email)
    await page.fill('input[name=password]', ADMIN.password)
    await page.press('input[name=password]', 'Enter')
    await page.locator('.ax-header__me').waitFor()
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await harness?.close()
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('kişisel ayarlar menüden açılır; dil, biçim ve tema kaydedilince sayfa ve tarayıcı kodu onları kullanır', async () => {
    await page.goto('/base/users')
    await page.locator('.ax-header__me').click()
    await shot('menu')
    await page.getByRole('menuitem', { name: 'Ayarlarım' }).click()
    await page.waitForURL('**/account/settings')
    await shot('settings')
    await page.getByLabel('Dil', { exact: true }).selectOption('en')
    await page.getByLabel('Tarih biçimi').selectOption('mdy/')
    await page.getByLabel('Tema').selectOption('dark')
    await page.getByRole('button', { name: 'Kaydet' }).first().click()
    await page.locator('html.dark[lang="en"]').waitFor({ state: 'attached' })
    expect(await page.locator('meta[name=atlas-format]').getAttribute('content')).toBe('{"number":"en-GB","date":"mdy/"}')
    expect(await page.getByLabel('Theme').inputValue()).toBe('dark')
    await shot('settings-en')
  }, 60_000)

  it('menüdeki tema düğmesi seçimi hesaba yazar', async () => {
    await page.goto('/account/settings')
    await page.locator('.ax-header__me').click()
    const saved = page.waitForResponse('**/account/preferences')
    await page.getByRole('menuitemcheckbox', { name: /theme/i }).click()
    expect((await saved).status()).toBe(204)
    await page.evaluate(() => localStorage.clear())
    await page.goto('/account/settings')
    expect(await page.getByLabel('Theme').inputValue()).toBe('light')
    expect(await page.locator('html.dark').count()).toBe(0)
  }, 60_000)

  it('çeviriler yazılır, önizlenir ve dil dosyasına kaydedilir', async () => {
    await page.goto(`${HOME}/modules/servis/translations`)
    await page.getByLabel('Alet', { exact: true }).fill('Tool')
    await page.getByLabel('Aletler', { exact: true }).fill('Tools')
    await shot('translations')
    await page.locator('[data-testid="builder-preview"]').first().click()
    await page.locator('[data-testid="builder-apply"]').click()
    const entries = () => JSON.parse(readFileSync(join(tmp, 'addons/servis/i18n/en.json'), 'utf8')) as Record<string, string>
    await expect.poll(() => entries()['Alet bulunamadı.'], { timeout: 15_000 }).toBe('The tool was not found.')
    expect(errors).toEqual([])
  }, 60_000)
})
