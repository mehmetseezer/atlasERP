/**
 * Module builder · görünüm ve otomasyon: CRM'in kullanmadığı biçimler. Durumlara göre pano, durumu olmayan kayıtta
 * kendi kayıtları, takvim ve hatırlatma, belge toplamıyla ölçü ve durumla sınırlı rapor. Üretilen kod tip
 * denetiminden ve kendi testlerinden geçer, gerçek uygulamada çalışır.
 */
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { run } from '@atlas/cli'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ROOT = resolve(import.meta.dirname, '../../..')
const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Job {
  id: string
  status: string
  version: number
  amountTotal: string
  share: string | null
}

describe('module builder · görünüm ve otomasyon', () => {
  let tmp = ''
  let harness: HttpHarness
  let client: CookieClient
  let companyId = ''
  let admin = ''
  const out: string[] = []
  const atlas = (...argv: string[]) => run(argv, { cwd: tmp, out: (l) => out.push(l), err: (l) => out.push(l) })
  const node = (...args: string[]) => {
    const r = spawnSync(process.execPath, args, { cwd: tmp, encoding: 'utf8' })
    return { ok: r.status === 0, output: r.stdout + r.stderr }
  }
  const cmd = <T>(name: string, input: unknown, as?: string) => harness.dispatch<T>(name, input, companyId, as)
  const ask = <T>(name: string, input: unknown = {}, as?: string) => harness.query<T>(name, input, companyId, as)

  beforeAll(async () => {
    mkdirSync(join(ROOT, 'var'), { recursive: true })
    tmp = mkdtempSync(join(ROOT, 'var', 'builder-features-'))
    cpSync(join(ROOT, 'addons/base'), join(tmp, 'addons/base'), { recursive: true, filter: (src) => !src.includes('node_modules') })
    expect(atlas('module:new', 'servis', '--name', 'Servis')).toBe(0)
    const job = {
      version: 1, name: 'job', label: 'İş', pluralLabel: 'İşler',
      fields: [
        { name: 'name', type: 'text', required: true, label: 'Ad' },
        { name: 'rate', type: 'int', label: 'Oran' },
        { name: 'dueOn', type: 'date', label: 'Termin' },
      ],
      lines: {
        fields: [{ name: 'qty', type: 'decimal', required: true, label: 'Miktar' }, { name: 'price', type: 'money', required: true, label: 'Fiyat' }],
        amount: { quantity: 'qty', price: 'price', label: 'Tutar' },
        totals: [{ field: 'amount', label: 'Toplam' }],
      },
      states: [{ id: 'draft', label: 'Taslak' }, { id: 'open', label: 'Açık' }, { id: 'done', label: 'Bitti' }],
      transitions: [{ id: 'start', label: 'Başlat', from: ['draft'], to: 'open' }, { id: 'finish', label: 'Bitir', from: ['open'], to: 'done' }],
      board: { by: 'status', amount: 'amountTotal' },
      measures: [{ name: 'share', label: 'Pay', left: 'amountTotal', right: 'rate', percent: true }],
      publishes: [{ event: 'job-finished', on: 'finish', fields: ['amountTotal'] }],
      reports: [{ id: 'open', label: 'Açık işler', states: ['open'], totals: ['share'] }],
      timeline: true,
    }
    writeFileSync(join(tmp, 'job.json'), JSON.stringify(job))
    expect(atlas('make:entity', 'servis', '--from', join(tmp, 'job.json')), out.at(-1)).toBe(0)
    expect(
      atlas('make:entity', 'servis', 'visit', '--label', 'Ziyaret', '--plural-label', 'Ziyaretler',
        '--fields', 'name:text!=Ad,ownerId:relation(base.user)~me=Sahip,visitOn:date=Tarih', '--features',
        JSON.stringify({
          ownership: { field: 'ownerId' }, calendar: { date: 'visitOn' }, timeline: true, customFields: true,
          notifies: [{ id: 'given', on: 'change:ownerId', to: ['ownerId'], title: 'Ziyaret size verildi' }],
          reminders: [{ id: 'today', date: 'visitOn', to: ['ownerId'], title: 'Ziyaret günü' }],
        })),
      out.at(-1)
    ).toBe(0)
    harness = await startHttpApp({ installModules: ['base', 'servis'], env: { ATLAS_ADDONS_PATH: join(tmp, 'addons') } })
    const setup = await harness.dispatch<{ companyId: string; userId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    admin = setup.userId
    client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    await client.get('/')
  }, 120_000)

  afterAll(async () => {
    await harness?.close()
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('üretilen kod tip denetiminden, kendi testlerinden ve modül denetiminden geçer', () => {
    writeFileSync(join(tmp, 'typecheck.json'), JSON.stringify({ extends: join(ROOT, 'tsconfig.base.json'), include: ['addons/servis/**/*.ts'], compilerOptions: { noEmit: true } }))
    expect(node(join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', join(tmp, 'typecheck.json')).output).toBe('')
    writeFileSync(join(tmp, 'vitest.config.mjs'), 'export default {}\n')
    const vitest = node(join(ROOT, 'node_modules/vitest/vitest.mjs'), 'run', '--root', tmp, 'addons/servis')
    expect(vitest.ok, vitest.output).toBe(true)
    expect(atlas('module:validate', 'servis', '--strict'), out.join('\n')).toBe(0)
  }, 120_000)

  it('durum panosunda sürüklemek düğmeyi çalıştırır; düğmesi olmayan geçiş reddedilir', async () => {
    const job = await cmd<Job>('servis.create-job.v1', { name: 'Montaj', rate: 25, lines: [{ qty: '2', price: '100' }] })
    expect(await ask<Job>('servis.get-job.v1', { id: job.id })).toMatchObject({ amountTotal: '200.00', share: '50' })
    const board = await client.get('/servis/jobs/board')
    expect(board.status, board.text.slice(0, 400)).toBe(200)
    expect(board.text).toContain('Montaj')
    const move = (to: string) => client.post(`/servis/jobs/${job.id}/move`, { status: to }, { accept: 'application/json' })
    expect((await move('done')).status).toBe(422)
    expect((await move('open')).status).toBe(200)
    expect(await ask<Job>('servis.get-job.v1', { id: job.id })).toMatchObject({ status: 'open' })
    expect((await client.get('/servis/jobs/reports/open')).text).toContain('50,00')
    expect((await move('done')).status).toBe(200)
    expect((await client.get('/servis/jobs/reports/open')).text).not.toContain('50,00')
    expect(await harness.drainOutbox()).toMatchObject({ retried: 0, dead: 0 })
  })

  it('durumu olmayan kayıtta kendi kayıtları, takvim, bildirim ve hatırlatma çalışır', async () => {
    const role = await cmd<{ id: string }>('base.create-role.v1', { name: 'Saha', permissions: ['servis.visit.read', 'servis.visit.create', 'servis.visit.update'] })
    const user = await cmd<{ id: string }>('base.create-user.v1', { name: 'Saha Kullanıcısı', email: 'saha@acme.test', roleIds: [role.id] })
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date())
    const visit = await cmd<{ id: string; version: number }>('servis.create-visit.v1', { name: 'Keşif', ownerId: admin, visitOn: today })
    expect(await ask('servis.list-visits.v1', {}, user.id)).toEqual([])
    await expect(ask('servis.get-visit.v1', { id: visit.id }, user.id)).rejects.toThrow()
    expect((await client.get('/servis/visits/calendar')).text).toContain('Keşif')
    await cmd('servis.update-visit.v1', { id: visit.id, version: visit.version, name: 'Keşif', ownerId: user.id, visitOn: today })
    expect(await ask<unknown[]>('servis.list-visits.v1', {}, user.id)).toHaveLength(1)
    await harness.runSchedule('servis.visit-reminders')
    await harness.drainJobs()
    const db = new Database(harness.dbFile, { readonly: true })
    try {
      const rows = db.prepare("SELECT kind FROM core_notifications WHERE user_id = ? AND kind LIKE 'servis.%' ORDER BY kind").all(user.id) as Array<{ kind: string }>
      expect(rows.map((r) => r.kind)).toEqual(['servis.visit-given', 'servis.visit-today'])
    } finally {
      db.close()
    }
    await expect(cmd('servis.create-visit.v1', { name: 'Kendi ziyareti', ownerId: user.id }, user.id)).resolves.toBeTruthy()
    const page = await client.get(`/servis/visits/${visit.id}`)
    expect(page.status).toBe(200)
  })
})
