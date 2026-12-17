/**
 * Base kurulum ekranları: numara serileri, şirket ayarları, kurulu modüller ve denetim kaydı.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

interface Sequence {
  code: string
  pattern: string
  reset: string
  overridden: boolean
  preview: string
  pending: unknown
}
interface Setting {
  key: string
  value: string
  isDefault: boolean
  options: Array<{ value: string; label: string }>
}

describe('Base kurulum', () => {
  let harness: HttpHarness
  let companyId: string
  let plainUserId: string

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: 'admin@acme.test', password: 'Yonetici-Parola-1' },
    })
    companyId = setup.companyId
    const role = await harness.dispatch<{ id: string }>(
      'base.create-role.v1',
      { name: 'Okuyucu', permissions: ['base.user.read'] },
      companyId
    )
    plainUserId = (
      await harness.dispatch<{ id: string }>(
        'base.create-user.v1',
        { name: 'Okuyucu', email: 'okur@acme.test', password: 'Okuyucu-Parola-26', roleIds: [role.id] },
        companyId
      )
    ).id
  }, 60_000)

  afterAll(async () => {
    await harness?.close()
  })

  const q = <T>(name: string, input: unknown = {}) => harness.query<T>(name, input, companyId)
  const run = <T>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)

  it('numara serileri listelenir; kullanılmamış seride şablon hemen değişir', async () => {
    const list = await q<Sequence[]>('base.list-sequences.v1')
    const approval = list.find((s) => s.code === 'base.approval-request')!
    expect(approval).toMatchObject({ pattern: 'ONY-{YYYY}-{SEQ:5}', reset: 'yearly', overridden: false, pending: null })
    expect(approval.preview).toMatch(/^ONY-\d{4}-00001$/)

    expect(
      await run('base.change-sequence-template.v1', {
        code: 'base.approval-request',
        pattern: 'OT-{YY}{MM}-{SEQ:4}',
        reset: 'monthly',
      })
    ).toEqual({
      appliesFrom: null,
    })
    const after = (await q<Sequence[]>('base.list-sequences.v1')).find((s) => s.code === 'base.approval-request')!
    expect(after).toMatchObject({ pattern: 'OT-{YY}{MM}-{SEQ:4}', reset: 'monthly', overridden: true })
    expect(
      (await q<{ preview: string }>('base.next-sequence-preview.v1', { documentType: 'base.approval-request' })).preview
    ).toMatch(/^OT-\d{4}-0001$/)
    await expect(
      run('base.change-sequence-template.v1', { code: 'base.approval-request', pattern: 'OT-{YYYY}', reset: 'yearly' })
    ).rejects.toThrow(/SEQ/)
  })

  it('şirket ayarları varsayılanla gelir, doğrulanır ve kaydedilir', async () => {
    const settings = await q<Setting[]>('base.get-company-settings.v1')
    const rate = settings.find((s) => s.key === 'finance.document_rate_type')!
    expect(rate).toMatchObject({ value: 'buying', isDefault: true })
    const term = settings.find((s) => s.key === 'documents.default_payment_term')!
    expect(term.options.length).toBeGreaterThan(0)

    await expect(
      run('base.update-company-settings.v1', { values: { 'stock.quantity_decimals': '9' } })
    ).rejects.toThrow()
    await expect(run('base.update-company-settings.v1', { values: { 'bilinmeyen.ayar': '1' } })).rejects.toThrow()
    await expect(
      run('base.update-company-settings.v1', { values: { 'documents.default_payment_term': 'olmayan' } })
    ).rejects.toThrow()

    const saved = await run<Setting[]>('base.update-company-settings.v1', {
      values: { 'stock.quantity_decimals': '2', 'documents.default_payment_term': term.options[0]!.value },
    })
    expect(saved.find((s) => s.key === 'stock.quantity_decimals')).toMatchObject({ value: '2', isDefault: false })
    expect(saved.find((s) => s.key === 'documents.default_payment_term')!.value).toBe(term.options[0]!.value)
  })

  it('kurulu modüller ve denetim kaydı listelenir', async () => {
    const modules = await q<Array<{ id: string; state: string; installState: string }>>('base.list-modules.v1')
    expect(modules.find((m) => m.id === 'base')).toMatchObject({ state: 'READY', installState: 'ENABLED' })

    const audit = await q<{
      entries: Array<{ action: string; module: string; changes: Array<{ field: string }> }>
      hasMore: boolean
    }>('base.search-audit-log.v1', { module: 'base' })
    const settingsEntry = audit.entries.find((e) => e.action.startsWith('base.update-company-settings'))!
    expect(settingsEntry.module).toBe('base')
    expect(settingsEntry.changes.map((c) => c.field)).toContain('stock.quantity_decimals')
    expect(audit.entries.some((e) => e.action.startsWith('base.change-sequence-template'))).toBe(true)
  })

  it('kurulum işlemleri yetki ister', async () => {
    await expect(harness.query('base.list-sequences.v1', {}, companyId, plainUserId)).rejects.toThrow(
      /yetki|Authorization|izin/i
    )
    await expect(harness.query('base.search-audit-log.v1', {}, companyId, plainUserId)).rejects.toThrow(
      /yetki|Authorization|izin/i
    )
    await expect(
      harness.dispatch(
        'base.update-company-settings.v1',
        { values: { 'stock.quantity_decimals': '1' } },
        companyId,
        plainUserId
      )
    ).rejects.toThrow(/yetki|Authorization|izin/i)
    // Diğer modüller ayarları okuyabilir.
    expect(await harness.query<Setting[]>('base.get-company-settings.v1', {}, companyId, plainUserId)).not.toHaveLength(
      0
    )
  })

  it('ekranlar: numara serileri, şirket ayarları, modüller, denetim kaydı', async () => {
    const client = harness.client()
    expect((await client.login('admin@acme.test', 'Yonetici-Parola-1')).status).toBe(303)
    expect((await client.get('/')).text).toContain('Kurulum')

    const seqs = await client.get('/base/sequences')
    expect(seqs.status).toBe(200)
    expect(seqs.text).toContain('Onay talebi')
    expect(seqs.text).not.toContain('@!component')
    const form = await client.get('/base/sequences/base.approval-request')
    expect(form.status).toBe(200)
    expect(form.text).toContain('Seri durumu')
    const bad = await client.post('/base/sequences/base.approval-request', { pattern: 'YOK', reset: 'yearly' })
    expect(bad.status).toBe(422)
    expect(bad.text).toContain('{SEQ}')
    const ok = await client.post('/base/sequences/base.approval-request', {
      pattern: 'ONY-{YYYY}-{SEQ:5}',
      reset: 'yearly',
    })
    expect(ok.status).toBe(303)

    const settings = await client.get('/base/settings')
    expect(settings.status).toBe(200)
    expect(settings.text).toContain('Belgelerde kullanılacak kur')
    const badSettings = await client.post('/base/settings', {
      documents__default_payment_term: '',
      documents__default_incoterm: '',
      documents__backdating_days: '999',
      finance__document_rate_type: 'buying',
      stock__quantity_decimals: '2',
    })
    expect(badSettings.status).toBe(422)
    expect(badSettings.text).toContain('en çok 365')
    const goodSettings = await client.post('/base/settings', {
      documents__default_payment_term: '',
      documents__default_incoterm: 'EXW',
      documents__backdating_days: '30',
      finance__document_rate_type: 'selling',
      stock__quantity_decimals: '2',
    })
    expect(goodSettings.status).toBe(303)
    expect(
      (await q<Setting[]>('base.get-company-settings.v1')).find((s) => s.key === 'finance.document_rate_type')!.value
    ).toBe('selling')

    const modules = await client.get('/base/modules')
    expect(modules.status).toBe(200)
    expect(modules.text).toContain('Sistem yönetimi')

    const audit = await client.get('/base/audit?module=base')
    expect(audit.status).toBe(200)
    expect(audit.text).toContain('base.update-company-settings')
    expect(audit.text).toContain('data-fact=')
    expect(audit.text).not.toContain('@!component')

    const reader = harness.client()
    expect((await reader.login('okur@acme.test', 'Okuyucu-Parola-26')).status).toBe(303)
    expect((await reader.get('/base/audit')).status).toBe(403)
  })
})
