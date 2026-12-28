/** Cari adresinde ilçe listesi seçilen ile göre gelir; gerçek tarayıcıda. Tarayıcı seçimi: support/browser.ts */
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import type { Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'
import { launch } from './support/browser.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const browser = await launch()

describe.skipIf(!browser)('cari adresi · tarayıcı', () => {
  let harness: HttpHarness
  let companyId: string
  let partnerId: string
  let page: Page

  const districtsOf = async (cityCode: string) =>
    (await harness.query<Array<{ name: string }>>('base.list-districts.v1', { cityCode }, companyId)).map((d) => d.name)
  const options = (field: string) => page.locator(`#${field}-list [role=option]`)
  const listed = async () => {
    await page.click('#districtId')
    const names = await options('districtId').locator('span > span').allTextContents()
    await page.keyboard.press('Escape')
    return names
  }
  const pick = async (field: string, name: string) => {
    await page.click(`#${field}`)
    await options(field).filter({ hasText: name }).first().click()
  }
  const value = (field: string) => page.locator(`input[name=${field}]`).inputValue()
  const shot = async (name: string) => {
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) })
  }

  beforeAll(async () => {
    process.chdir(fileURLToPath(new URL('../', import.meta.url)))
    harness = await startHttpApp({ installModules: ['base', 'contacts'], env: { RATE_LIMIT_PER_MINUTE: '5000' } })
    companyId = (
      await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
        company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
        admin: { name: 'Sistem Yöneticisi', ...ADMIN },
      })
    ).companyId
    const [office] = await harness.query<Array<{ id: string }>>('base.list-tax-offices.v1', {}, companyId)
    const taxOfficeId = office!.id
    partnerId = (
      await harness.dispatch<{ id: string }>(
        'contacts.create-partner.v1',
        { kind: 'company', name: 'Delta Gıda A.Ş.', countryCode: 'TR', taxNumber: '1234567808', taxOfficeId, roles: ['customer'] },
        companyId
      )
    ).id
    const context = await browser!.newContext({ viewport: { width: 1300, height: 800 }, baseURL: harness.baseUrl })
    page = await context.newPage()
    await page.goto('/')
    await page.fill('input[name=email]', ADMIN.email)
    await page.fill('input[name=password]', ADMIN.password)
    await page.press('input[name=password]', 'Enter')
    await page.waitForSelector('#app-sidebar')
    const _csrf = (await page.locator('meta[name="csrf-token"]').getAttribute('content'))!
    await page.request.post('/tours/seen', { form: { _csrf } })
    await page.goto(`/contacts/partners/${partnerId}/addresses/new`)
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await harness?.close()
  })

  it('il seçilmeden ilçe listelenmez, il seçilince yalnızca onun ilçeleri gelir', async () => {
    await page.click('#districtId')
    await expect.poll(() => page.getByText('Önce il seçin.').isVisible()).toBe(true)
    await shot('1-il-secilmeden')
    await page.keyboard.press('Escape')
    expect(await listed()).toEqual([])

    await pick('cityCode', 'Ankara')
    await expect.poll(listed).toEqual(await districtsOf('TR-06'))
    await page.click('#districtId')
    await shot('2-ankara-ilceleri')
    await page.keyboard.press('Escape')
  })

  it('il değişince eski ilçe silinir; aynı il yeniden seçilirse kalır', async () => {
    await pick('districtId', 'Çankaya')
    expect(await value('districtId')).not.toBe('')
    await pick('cityCode', 'Ankara')
    await page.waitForTimeout(100)
    expect(await value('districtId')).not.toBe('')

    await pick('cityCode', 'İzmir')
    await expect.poll(() => value('districtId')).toBe('')
    expect(await listed()).toEqual(await districtsOf('TR-35'))
  })

  it('kayıtlı adres açılınca ilçesi seçili gelir ve liste o ilindir', async () => {
    await pick('districtId', 'Bornova')
    await page.fill('input[name=line1]', 'Kazımdirik Mah. 1')
    await page.click('button[type=submit][form=child-form]')
    await page.waitForURL(/saved=child/)
    await page.locator(`a[href*="/addresses/"]:not([href$="/new"])`).first().click()
    await page.waitForSelector('#districtId')
    await expect.poll(() => page.locator('#districtId').innerText()).toContain('Bornova')
    expect(await listed()).toEqual(await districtsOf('TR-35'))
  })
})
