/**
 * Sistem yönetimi çalışma alanı ve ana sayfadaki "Onayımı bekleyenler" kutucuğu
 * (Modül Kitapçığı base, "Ekranlar ve menü"): kutucuklar izne göre görünür.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const SALES = { email: 'satis@acme.test', password: 'Mavi-Deniz-Kalem-41' }
const VIEWER = { email: 'izleyici@acme.test', password: 'Kirmizi-Dag-Defter-73' }

describe('Sistem yönetimi çalışma alanı', () => {
  let harness: HttpHarness
  let companyId: string

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base'] })
    const setup = await harness.dispatch<{ companyId: string; userId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    const salesRole = await harness.dispatch<{ id: string }>(
      'base.create-role.v1',
      { name: 'Satış', permissions: ['base.approval.read'] },
      companyId
    )
    const viewerRole = await harness.dispatch<{ id: string }>(
      'base.create-role.v1',
      { name: 'İzleyici', permissions: ['base.company.read'] },
      companyId
    )
    const sales = await harness.dispatch<{ id: string }>(
      'base.create-user.v1',
      { name: 'Satış Uzmanı', email: SALES.email, roleIds: [salesRole.id] },
      companyId
    )
    const viewer = await harness.dispatch<{ id: string }>(
      'base.create-user.v1',
      { name: 'İzleyici', email: VIEWER.email, roleIds: [viewerRole.id] },
      companyId
    )
    await harness.dispatch('base.set-user-password.v1', { id: sales.id, password: SALES.password }, companyId)
    await harness.dispatch('base.set-user-password.v1', { id: viewer.id, password: VIEWER.password }, companyId)
    await harness.dispatch(
      'base.create-approval-rule.v1',
      {
        name: 'Tüm satış siparişleri',
        documentType: 'sales.order',
        priority: 10,
        isActive: true,
        steps: [{ approverType: 'user', approverId: setup.userId }],
      },
      companyId
    )
    await harness.dispatch(
      'base.request-approval.v1',
      {
        documentType: 'sales.order',
        documentId: 'SO-1',
        documentNo: 'SS-2026-1',
        title: 'Delta Gıda siparişi',
        amount: '1250.00',
        currency: 'TRY',
      },
      companyId,
      sales.id
    )
  }, 60_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('yönetici tüm kutucukları ve onayını bekleyen talebi görür', async () => {
    const client = harness.client()
    expect((await client.login(ADMIN.email, ADMIN.password)).status).toBe(303)
    const page = await client.get('/base/workspace')
    expect(page.status).toBe(200)
    for (const label of [
      'Onayımı bekleyenler',
      'Bekleyen onaylar (tümü)',
      'Etkin kullanıcı',
      'Son TCMB kuru',
      'Çalışan modül',
    ]) {
      expect(page.text).toContain(label)
    }
    expect(page.text).toContain('Delta Gıda siparişi')
    expect(page.text).toContain('Henüz TCMB kuru alınmadı')
  })

  it('ana sayfa onaylayıcıya bekleyen talep sayısını gösterir', async () => {
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    const home = await client.get('/')
    expect(home.text).toContain('data-widget="base.approvals"')
    expect(home.text).toMatch(/Onayımı bekleyenler[\s\S]*?ax-kpi__value">\s*1/)
  })

  it('onay izni olmayan kullanıcı ana sayfada kutucuğu görmez, çalışma alanında da sadece izinli kutucuklar çıkar', async () => {
    const client = harness.client()
    expect((await client.login(VIEWER.email, VIEWER.password)).status).toBe(303)
    expect((await client.get('/')).text).not.toContain('base.approvals')
    const page = await client.get('/base/workspace')
    expect(page.status).toBe(200)
    expect(page.text).toContain('Son TCMB kuru')
    expect(page.text).not.toContain('Etkin kullanıcı')
    expect(page.text).not.toContain('Onayımı bekleyenler')
  })

  it('talep sahibi kendi talebi için onaylayıcı sayılmaz', async () => {
    const client = harness.client()
    await client.login(SALES.email, SALES.password)
    const home = await client.get('/')
    expect(home.text).toMatch(/Onayımı bekleyenler[\s\S]*?ax-kpi__value">\s*0/)
  })
})
