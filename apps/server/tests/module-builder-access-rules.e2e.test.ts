/**
 * Module builder · ekip görünürlüğü, izne bağlı alan, listede toplu işlem (ADR-0023) ve kayda bağlı yazışma (ADR-0024).
 * Üretilen kod tip denetiminden ve kendi testlerinden geçer, kurallar gerçek uygulamada iki kullanıcıyla denenir.
 */
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { run } from '@atlas/cli'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ROOT = resolve(import.meta.dirname, '../../..')
const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const USTA = { name: 'Umut Usta', email: 'umut@acme.test', password: 'Teknisyen-Parola-1' }
const KOMSU = { name: 'Kemal Komşu', email: 'kemal@acme.test', password: 'Teknisyen-Parola-2' }

interface Job {
  id: string
  version: number
  status: string
  name: string
  cost: string | null
  ownerId: string | null
  crewId: string | null
}

const CREW = {
  version: 1, name: 'crew', label: 'Ekip', pluralLabel: 'Ekipler',
  fields: [
    { name: 'name', type: 'text', required: true, label: 'Ad' },
    { name: 'leadId', type: 'relation', target: 'base.user', label: 'Lider' },
  ],
}
const MEMBER = {
  version: 1, name: 'crew-member', label: 'Üye', pluralLabel: 'Üyeler',
  fields: [
    { name: 'crewId', type: 'relation', target: 'crew', required: true, label: 'Ekip' },
    { name: 'userId', type: 'relation', target: 'base.user', required: true, label: 'Kişi' },
  ],
}
const JOB = {
  version: 1, name: 'job', label: 'İş', pluralLabel: 'İşler',
  fields: [
    { name: 'name', type: 'text', required: true, label: 'Ad' },
    { name: 'ownerId', type: 'relation', target: 'base.user', label: 'Sorumlu', default: 'me' },
    { name: 'crewId', type: 'relation', target: 'crew', label: 'Ekip' },
    { name: 'email', type: 'text', label: 'E-posta' },
    { name: 'dueOn', type: 'date', label: 'Tarih' },
    { name: 'cost', type: 'money', label: 'Maliyet', permission: 'cost' },
    { name: 'note', type: 'text', label: 'Kapanış notu', readOnly: true },
  ],
  states: [{ id: 'open', label: 'Açık' }, { id: 'done', label: 'Bitti' }, { id: 'closed', label: 'Kapandı' }],
  transitions: [
    { id: 'finish', label: 'Bitir', from: ['open'], to: 'done', bulk: true },
    { id: 'close-out', label: 'Kapat', from: ['done'], to: 'closed', bulk: true, ask: [{ field: 'note', required: true }] },
  ],
  ownership: { field: 'ownerId', team: { field: 'crewId', members: 'crew-member', lead: 'leadId' } },
  bulkDelete: true,
  messages: { email: 'email' },
  timeline: true, customFields: true, calendar: { date: 'dueOn' }, board: { by: 'status' }, export: true,
  reports: [{ id: 'summary', label: 'Özet', groups: ['status'], date: 'dueOn' }],
}

describe('module builder · erişim kuralları, toplu işlem ve yazışma', () => {
  let tmp = ''
  let harness: HttpHarness
  let admin: CookieClient
  let umut: CookieClient
  let kemal: CookieClient
  let companyId = ''
  const ids = { umut: '', kemal: '', crew: '', other: '' }
  const out: string[] = []
  const atlas = (...argv: string[]) => run(argv, { cwd: tmp, out: (l) => out.push(l), err: (l) => out.push(l) })
  const node = (...args: string[]) => {
    const r = spawnSync(process.execPath, args, { cwd: tmp, encoding: 'utf8' })
    return { ok: r.status === 0, output: r.stdout + r.stderr }
  }
  const make = (definition: object, ...flags: string[]) => {
    writeFileSync(join(tmp, 'tanim.json'), JSON.stringify(definition))
    expect(atlas('make:entity', 'saha', '--from', join(tmp, 'tanim.json'), ...flags), out.at(-1)).toBe(0)
  }
  const cmd = <T = Job>(name: string, input: unknown) => harness.dispatch<T>(`saha.${name}.v1`, input, companyId)
  const open = (over: object = {}) => cmd('create-job', { name: 'Kombi bakımı', ownerId: null, ...over })
  const read = (id: string) => harness.query<Job>('saha.get-job.v1', { id }, companyId)
  const login = async (who: { email: string; password: string }) => {
    const client = harness.client()
    await client.login(who.email, who.password)
    await client.get('/')
    return client
  }

  beforeAll(async () => {
    mkdirSync(join(ROOT, 'var'), { recursive: true })
    tmp = mkdtempSync(join(ROOT, 'var', 'builder-access-'))
    cpSync(join(ROOT, 'addons/base'), join(tmp, 'addons/base'), { recursive: true, filter: (src) => !src.includes('node_modules') })
    expect(atlas('module:new', 'saha', '--name', 'Saha')).toBe(0)
    make(CREW)
    make(MEMBER)
    make(JOB)
    // Bileşimler: kaydın kendisi ekip; satırlı belgede toplu düğme ve izne bağlı alan; yalnız toplu silme.
    make({
      ...CREW, name: 'squad', label: 'Takım', pluralLabel: 'Takımlar',
    })
    make({ ...MEMBER, name: 'squad-member', fields: [{ ...MEMBER.fields[0], name: 'squadId', target: 'squad' }, MEMBER.fields[1]] })
    make({ ...CREW, name: 'squad', label: 'Takım', pluralLabel: 'Takımlar', ownership: { field: 'leadId', team: { field: 'id', members: 'squad-member' } } }, '--update')
    make({
      version: 1, name: 'order', label: 'Fiş', pluralLabel: 'Fişler',
      fields: [
        { name: 'name', type: 'text', required: true, label: 'Ad' },
        { name: 'margin', type: 'decimal', label: 'Marj', permission: 'margin', readOnly: true },
        { name: 'supplierNote', type: 'textarea', label: 'Tedarikçi notu', permission: 'margin' },
        { name: 'ownerId', type: 'relation', target: 'base.user', label: 'Sorumlu' },
        { name: 'crewId', type: 'relation', target: 'crew', label: 'Ekip' },
      ],
      ownership: { field: 'ownerId', team: { field: 'crewId', members: 'crew-member' } },
      lines: { fields: [{ name: 'qty', type: 'decimal', required: true, label: 'Miktar' }] },
      states: [{ id: 'draft', label: 'Taslak' }, { id: 'confirmed', label: 'Onaylı' }],
      transitions: [{ id: 'confirm', label: 'Onayla', from: ['draft'], to: 'confirmed', bulk: true, approval: {}, requireLines: true }],
      messages: {},
    })
    make({ version: 1, name: 'tag', label: 'Etiket', pluralLabel: 'Etiketler', fields: [{ name: 'name', type: 'text', required: true, label: 'Ad' }], bulkDelete: true })
    harness = await startHttpApp({ installModules: ['base', 'saha'], env: { ATLAS_ADDONS_PATH: join(tmp, 'addons'), ATLAS_MAIL_TRANSPORT: 'log' } })
    companyId = (
      await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
        company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
        admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
      })
    ).companyId
    const job = (...actions: string[]) => actions.map((a) => `saha.job.${a}`)
    const role = await harness.dispatch<{ id: string }>(
      'base.create-role.v1',
      { name: 'Teknisyen', permissions: ['base.user.read', 'saha.crew.read', ...job('read', 'create', 'update', 'delete', 'finish', 'export', 'report')] },
      companyId
    )
    for (const [key, who] of [['umut', USTA], ['kemal', KOMSU]] as const) {
      ids[key] = (await harness.dispatch<{ id: string }>('base.create-user.v1', who, companyId)).id
      await harness.dispatch('base.set-user-roles.v1', { userId: ids[key], roleIds: [role.id] }, companyId)
    }
    ids.crew = (await cmd('create-crew', { name: 'Kuzey', leadId: null })).id
    ids.other = (await cmd('create-crew', { name: 'Güney', leadId: ids.kemal })).id
    await cmd('create-crew-member', { crewId: ids.crew, userId: ids.umut })
    ;[admin, umut, kemal] = [await login(ADMIN), await login(USTA), await login(KOMSU)]
  }, 180_000)

  afterAll(async () => {
    await harness?.close()
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('üretilen kod tip denetiminden, kendi testlerinden ve modül denetiminden geçer', () => {
    writeFileSync(join(tmp, 'typecheck.json'), JSON.stringify({ extends: join(ROOT, 'tsconfig.base.json'), include: ['addons/saha/**/*.ts'], compilerOptions: { noEmit: true } }))
    expect(node(join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', join(tmp, 'typecheck.json')).output).toBe('')
    writeFileSync(join(tmp, 'vitest.config.mjs'), 'export default {}\n')
    const vitest = node(join(ROOT, 'node_modules/vitest/vitest.mjs'), 'run', '--root', tmp, 'addons/saha')
    expect(vitest.ok, vitest.output).toBe(true)
    expect(atlas('module:validate', 'saha', '--strict'), out.join('\n')).toBe(0)
  }, 120_000)

  it('ekip üyesi ve lideri ekibin kaydını her ekranda görür, başkası hiçbirinde göremez', async () => {
    const north = await open({ name: 'Kuzey işi', crewId: ids.crew, dueOn: '2026-03-02' })
    const south = await open({ name: 'Güney işi', crewId: ids.other, dueOn: '2026-03-02' })
    const loose = await open({ name: 'Sahipsiz iş' })
    const own = await open({ name: 'Kemalin işi', ownerId: ids.kemal })
    for (const path of ['/saha/jobs', '/saha/jobs/export', '/saha/jobs/board', '/saha/jobs/calendar?month=2026-03']) {
      const [a, b] = [(await umut.get(path)).text, (await kemal.get(path)).text]
      expect([a.includes('Kuzey işi'), a.includes('Güney işi'), a.includes('Kemalin işi')], path).toEqual([true, false, false])
      expect([b.includes('Kuzey işi'), b.includes('Güney işi')], path).toEqual([false, true])
    }
    expect((await umut.get(`/saha/jobs/${north.id}`)).status).toBe(200)
    for (const id of [south.id, own.id]) {
      expect((await umut.get(`/saha/jobs/${id}`)).status).toBe(404)
      expect((await umut.get(`/records/saha.jobs.show/${id}/messages`)).status).toBe(404)
      expect((await umut.post(`/saha/jobs/${id}/finish`, { version: '1' })).status).toBe(404)
    }
    // Sahibi de ekibi de olmayan kayıt herkesin üstlenebileceği kayıttır.
    expect((await umut.get(`/saha/jobs/${loose.id}`)).status).toBe(200)
    expect((await admin.get('/saha/jobs')).text).toContain('Kemalin işi')
  })

  it('kişi kaydı üyesi olmadığı ekibe veremez, ekip kuyruğundaki kaydı üstlenebilir', async () => {
    const record = await open({ name: 'Kuyruk', crewId: ids.crew })
    const save = (over: Record<string, string>) => umut.post(`/saha/jobs/${record.id}`, { version: '1', name: 'Kuyruk', ownerId: '', crewId: ids.crew, email: '', dueOn: '', ...over })
    expect((await save({ crewId: ids.other })).status).toBe(422)
    expect((await save({ ownerId: ids.kemal })).status).toBe(422)
    expect((await save({ ownerId: ids.umut })).status).toBe(303)
    expect(await read(record.id)).toMatchObject({ ownerId: ids.umut, crewId: ids.crew })
  })

  it('izne bağlı değer izni olmayana gönderilmez, değiştirilemez ve kaydedince kaybolmaz', async () => {
    const record = await open({ name: 'Pahalı iş', crewId: ids.crew, cost: '1234.5' })
    for (const path of ['/saha/jobs', `/saha/jobs/${record.id}`, '/saha/jobs/export', '/saha/jobs/reports/summary']) {
      const text = (await umut.get(path)).text
      expect(text, path).not.toMatch(/1\.?234/)
      expect(text, path).not.toContain('Maliyet')
      expect((await admin.get(path)).text, path).toContain('Maliyet')
    }
    expect((await admin.get(`/saha/jobs/${record.id}`)).text).toMatch(/1\.?234/)
    const body = { version: '1', name: 'Pahalı iş 2', ownerId: '', crewId: ids.crew, email: '', dueOn: '' }
    expect((await umut.post(`/saha/jobs/${record.id}`, { ...body, cost: '1' })).status).not.toBe(303)
    expect((await umut.post(`/saha/jobs/${record.id}`, body)).status).toBe(303)
    expect(await read(record.id)).toMatchObject({ name: 'Pahalı iş 2', cost: '1234.5' })
  })

  it('toplu işlem her kaydı tekli kuralla çalıştırır, yapılamayanı nedeniyle söyler', async () => {
    const [a, b, hidden] = [await open({ name: 'Toplu A', crewId: ids.crew }), await open({ name: 'Toplu B', crewId: ids.crew }), await open({ name: 'Gizli', ownerId: ids.kemal })]
    const list = (await umut.get('/saha/jobs')).text
    expect(list).toContain(`name="pick_${a.id}"`)
    expect(list).not.toContain(`pick_${hidden.id}`)
    expect(list).not.toContain('/saha/jobs/bulk/close-out')

    const pick = (...jobs: Array<{ id: string; version: number }>) => Object.fromEntries(jobs.map((j) => [`pick_${j.id}`, String(j.version)]))
    const ok = await umut.post('/saha/jobs/bulk/finish', pick(a))
    expect(ok.status).toBe(303)
    expect((await umut.get(ok.headers.get('location')!)).text).toContain('1 kayıtta işlem yapıldı.')
    const mixed = await umut.post('/saha/jobs/bulk/finish', pick(b, { id: a.id, version: 1 }, hidden))
    expect(mixed.text).toContain('Toplu A')
    expect(mixed.text).not.toContain('Gizli')
    expect([(await read(a.id)).status, (await read(b.id)).status, (await read(hidden.id)).status]).toEqual(['done', 'done', 'open'])

    const [doneA, doneB] = [await read(a.id), await read(b.id)]
    expect((await umut.post('/saha/jobs/bulk/close-out', { ...pick(doneA), note: 'x' })).status).toBe(403)
    expect((await admin.post('/saha/jobs/bulk/close-out', { ...pick(doneA), note: '' })).text).toContain('Kapanış notu')
    expect((await admin.post('/saha/jobs/bulk/close-out', { ...pick(doneA, doneB), note: 'Teslim' })).status).toBe(303)
    expect(await read(b.id)).toMatchObject({ status: 'closed', note: 'Teslim' })
    expect((await admin.post('/saha/jobs/bulk/finish', {})).status).toBe(422)
  })

  it('yazışma sekmesi yalnız bildirilen kayıtta çıkar; yazma ayrı izin ister', async () => {
    const record = await open({ name: 'Yazışmalı', crewId: ids.crew, email: 'musteri@ornek.test' })
    const base = `/records/saha.jobs.show/${record.id}`
    expect((await umut.get(`/saha/jobs/${record.id}`)).text).toContain(`src="${base}/messages"`)
    const crew = await admin.get(`/saha/crews/${ids.crew}`)
    expect(crew.text).not.toContain('>Yazışma<')
    expect((await admin.get(`/records/saha.crews.show/${ids.crew}/messages`)).status).toBe(404)

    expect((await admin.get(`${base}/messages`)).text).toContain('value="musteri@ornek.test"')
    expect((await umut.get(`${base}/messages`)).text).not.toContain('E-posta gönder')
    const letter = { recipient: 'musteri@ornek.test', subject: 'Randevu', body: 'Yarın <b>10.00</b>' }
    expect((await umut.post(`${base}/messages`, letter)).status).toBe(403)
    const bad = await admin.post(`${base}/messages`, { ...letter, recipient: 'yok' })
    expect([bad.status, bad.text.includes('geçerli bir e-posta adresi yazın'), bad.text.includes('Randevu')]).toEqual([422, true, true])
    expect((await admin.post(`${base}/messages`, letter)).status).toBe(303)
    const shown = (await umut.get(`${base}/messages`)).text
    expect(shown).toContain('Yarın &lt;b&gt;10.00&lt;/b&gt;')
    expect(shown).toMatch(/Gönderiliyor|Gönderildi/)
    expect((await admin.get(`${base}/activity`)).text).toContain('E-posta yazıldı')
  })
})
