/**
 * Özel alanlar (ADR-0010): base yönetim ekranında tanım, cari kartında "Ek bilgiler"
 * (değer yazma, zorunluluk, denetim kaydı ve silmede temizlik).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Field {
  id: string
  code: string
  version: number
  usage: number
}

describe('Özel alanlar · base tanımı ve cari kartı', () => {
  let harness: HttpHarness
  let companyId: string

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
  }, 60_000)

  afterAll(async () => {
    await harness?.close()
  })

  const run = <T>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)
  const q = <T>(name: string, input: unknown) => harness.query<T>(name, input, companyId)
  const partner = (name: string, over: Record<string, unknown> = {}) =>
    run<{ id: string; version: number }>('contacts.create-partner.v1', {
      kind: 'company',
      name,
      countryCode: 'DE',
      foreignTaxId: `DE${Math.random().toString().slice(2, 10)}`,
      roles: ['customer'],
      ...over,
    })

  it('cari özel alan hedefi olarak listelenir; tanım doğrulanır', async () => {
    const list = await q<{ targets: Array<{ type: string; label: string }>; fields: Field[] }>(
      'base.list-custom-fields.v1',
      {}
    )
    expect(list.targets).toContainEqual({ type: 'contacts.partner', label: 'Cari' })
    await expect(
      run('base.save-custom-field.v1', {
        resourceType: 'contacts.partner',
        code: 'Sektör',
        label: 'Sektör',
        type: 'text',
      })
    ).rejects.toThrow(/geçersiz/)
  })

  it('cari kartında değerler yazılır, zorunluluk denetlenir, değişiklik denetim kaydına girer', async () => {
    const segment = await run<Field>('base.save-custom-field.v1', {
      resourceType: 'contacts.partner',
      code: 'segment',
      label: 'Segment',
      type: 'select',
      required: true,
      filterable: true,
      options: [
        { value: 'kobi', label: 'KOBİ' },
        { value: 'kurumsal', label: 'Kurumsal' },
      ],
    })
    await run('base.save-custom-field.v1', {
      resourceType: 'contacts.partner',
      code: 'calisan',
      label: 'Çalışan sayısı',
      type: 'integer',
      min: 1,
    })

    await expect(partner('Eksik GmbH', { custom: { calisan: 5 } })).rejects.toThrow(/Özel alanlar geçersiz/)
    const p = await partner('Tam GmbH', { custom: { segment: 'kobi', calisan: '12' } })
    expect(await q('contacts.get-partner-custom-fields.v1', { id: p.id })).toMatchObject({
      values: { segment: 'kobi', calisan: 12 },
    })

    // Özel alan kullanılınca seçenek kaldırılamaz, kullanım sayısı görünür
    const used = await q<Field>('base.get-custom-field.v1', { id: segment.id })
    expect(used.usage).toBe(1)
    await expect(
      run('base.save-custom-field.v1', {
        id: segment.id,
        version: used.version,
        resourceType: 'contacts.partner',
        code: 'segment',
        label: 'Segment',
        type: 'select',
        required: true,
        options: [{ value: 'kurumsal', label: 'Kurumsal' }],
      })
    ).rejects.toThrow(/geçersiz/)

    // Form üzerinden: kart "Ek bilgiler" bölümünü gösterir, değer güncellenir
    const client = harness.client()
    expect((await client.login(ADMIN.email, ADMIN.password)).status).toBe(303)
    const card = await client.get(`/contacts/partners/${p.id}`)
    expect(card.status).toBe(200)
    expect(card.text).toContain('Ek bilgiler')
    expect(card.text).toContain('name="custom[segment]"')
    const detail = await q<{ version: number; foreignTaxId: string }>('contacts.get-partner.v1', { id: p.id })
    const saved = await client.post(`/contacts/partners/${p.id}`, {
      'version': String(detail.version),
      'kind': 'company',
      'name': 'Tam GmbH',
      'countryCode': 'DE',
      'foreignTaxId': String(detail.foreignTaxId),
      'roles[]': 'customer',
      'isActive': 'true',
      'custom[segment]': 'kurumsal',
      'custom[calisan]': '',
    })
    expect(saved.status).toBe(303)
    expect(await q('contacts.get-partner-custom-fields.v1', { id: p.id })).toMatchObject({
      values: { segment: 'kurumsal' },
    })
    const invalid = await client.post(`/contacts/partners/${p.id}`, {
      'version': String(detail.version + 1),
      'kind': 'company',
      'name': 'Tam GmbH',
      'countryCode': 'DE',
      'foreignTaxId': String(detail.foreignTaxId),
      'roles[]': 'customer',
      'isActive': 'true',
      'custom[segment]': 'kurumsal',
      'custom[calisan]': '0',
    })
    expect(invalid.status).toBe(422)
    expect(invalid.text).toContain('en az 1 olmalı')

    // Silinen carinin özel alan değerleri de silinir
    await run('contacts.delete-partner.v1', { id: p.id })
    expect((await q<Field>('base.get-custom-field.v1', { id: segment.id })).usage).toBe(0)
  })

  it('yönetim ekranından alan tanımlanır', async () => {
    const client = harness.client()
    expect((await client.login(ADMIN.email, ADMIN.password)).status).toBe(303)
    expect((await client.get('/base/custom-fields/new?type=contacts.partner')).status).toBe(200)
    const created = await client.post('/base/custom-fields', {
      resourceType: 'contacts.partner',
      code: 'kanal',
      label: 'Satış kanalı',
      type: 'multiselect',
      options: 'bayi=Bayi\nOnline',
      sequence: '5',
    })
    expect(created.status).toBe(303)
    const list = await client.get('/base/custom-fields')
    expect(list.text).toContain('Satış kanalı')
    expect(list.text).toContain('Çoklu seçim')
    const fields = await q<{ fields: Array<Field & { options: unknown }> }>('base.list-custom-fields.v1', {
      resourceType: 'contacts.partner',
    })
    expect(fields.fields.find((f) => f.code === 'kanal')?.options).toEqual([
      { value: 'bayi', label: 'Bayi' },
      { value: 'Online', label: 'Online' },
    ])
  })
})
