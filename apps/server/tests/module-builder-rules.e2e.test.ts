/**
 * Module builder · alan ve düğme kuralları: salt okunur alan, sınır, koşullu görünürlük, bilgi isteyen düğme ve menü
 * grubu. Üretilen kod tip denetiminden ve kendi testlerinden geçer, gerçek uygulamada çalışır.
 */
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { run } from '@atlas/cli'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ROOT = resolve(import.meta.dirname, '../../..')
const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Claim {
  id: string
  version: number
  status: string
  cardNo: string
  rate: string | null
  reason: string
  score: number | null
  dueOn: string | null
  causeId: string | null
}

const CLAIM = {
  version: 1, name: 'claim', label: 'Talep', pluralLabel: 'Talepler', menu: 'İşlemler',
  fields: [
    { name: 'name', type: 'text', required: true, label: 'Ad' },
    { name: 'kind', type: 'select', required: true, label: 'Ödeme', options: [{ value: 'cash', label: 'Nakit' }, { value: 'card', label: 'Kart' }] },
    { name: 'urgent', type: 'bool', label: 'Acil' },
    { name: 'cardNo', type: 'text', label: 'Kart no', showWhen: { field: 'kind', values: ['card'], required: true } },
    { name: 'dueOn', type: 'date', label: 'Son tarih', showWhen: { field: 'urgent', values: ['true'] } },
    { name: 'rate', type: 'decimal', label: 'Oran', min: '0', max: '100' },
    { name: 'reason', type: 'textarea', label: 'Ret nedeni', readOnly: true },
    { name: 'causeId', type: 'relation', label: 'Ret sınıfı', target: 'cause', readOnly: true },
    { name: 'score', type: 'int', label: 'Puan', readOnly: true, default: '10' },
  ],
  states: [{ id: 'draft', label: 'Taslak' }, { id: 'rejected', label: 'Reddedildi' }, { id: 'closed', label: 'Kapandı' }],
  transitions: [
    { id: 'reject', label: 'Reddet', from: ['draft'], to: 'rejected', ask: [{ field: 'reason', required: true }, { field: 'causeId' }] },
    { id: 'close-out', label: 'Kapat', from: ['draft', 'rejected'], to: 'closed', ask: [{ field: 'score' }], requireFields: ['score'] },
  ],
  board: { by: 'status' },
  timeline: true,
}

describe('module builder · alan ve düğme kuralları', () => {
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
  const make = (definition: object) => {
    writeFileSync(join(tmp, 'claim.json'), JSON.stringify(definition))
    expect(atlas('make:entity', 'servis', '--from', join(tmp, 'claim.json')), out.at(-1)).toBe(0)
  }
  const cmd = <T = Claim>(name: string, input: unknown, as?: string) => harness.dispatch<T>(`servis.${name}.v1`, input, companyId, as)
  const open = (over: object = {}) => cmd('create-claim', { name: 'Yol', kind: 'cash', ...over })

  beforeAll(async () => {
    mkdirSync(join(ROOT, 'var'), { recursive: true })
    tmp = mkdtempSync(join(ROOT, 'var', 'builder-rules-'))
    cpSync(join(ROOT, 'addons/base'), join(tmp, 'addons/base'), { recursive: true, filter: (src) => !src.includes('node_modules') })
    expect(atlas('module:new', 'servis', '--name', 'Servis')).toBe(0)
    expect(atlas('make:entity', 'servis', 'cause', '--label', 'Sınıf', '--plural-label', 'Sınıflar', '--fields', 'name:text!=Ad'), out.at(-1)).toBe(0)
    make(CLAIM)
    // Onay ve satırla birlikte: düğmenin ortak adım işlevi de sorulan değeri yazar.
    make({
      version: 1, name: 'order', label: 'Fiş', pluralLabel: 'Fişler',
      fields: [{ name: 'name', type: 'text', required: true, label: 'Ad' }, { name: 'note', type: 'text', label: 'Onay notu', readOnly: true }],
      lines: { fields: [{ name: 'qty', type: 'decimal', required: true, label: 'Miktar', min: '1' }] },
      states: [{ id: 'draft', label: 'Taslak' }, { id: 'confirmed', label: 'Onaylı' }],
      transitions: [{ id: 'confirm', label: 'Onayla', from: ['draft'], to: 'confirmed', approval: {}, requireFields: ['note'], ask: [{ field: 'note', required: true }] }],
    })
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

  it('salt okunur alan girdiden alınmaz, varsayılanıyla başlar; sınır dışı değer reddedilir', async () => {
    expect(await open({ reason: 'elle', score: 99 })).toMatchObject({ reason: '', score: 10 })
    await expect(open({ rate: '100,01' })).rejects.toThrow(/Geçersiz girdi/)
    expect(await open({ rate: '100' })).toMatchObject({ rate: '100' })
  })

  it('koşullu alan görünmüyorsa boş kaydedilir, görünüyorsa zorunluluğu denetlenir', async () => {
    expect(await open({ cardNo: '4111', dueOn: '2026-01-31' })).toMatchObject({ cardNo: '', dueOn: null })
    expect(await open({ kind: 'card', cardNo: '4111', urgent: true, dueOn: '2026-01-31' })).toMatchObject({ cardNo: '4111', dueOn: '2026-01-31' })
    await expect(open({ kind: 'card' })).rejects.toThrow(/Geçersiz girdi/)
    const form = (await client.get('/servis/claims/new')).text
    expect(form).toMatch(/data-when="kind" data-when-in="card" hidden disabled/)
    const record = await open({ kind: 'card', cardNo: '4111' })
    expect((await client.get(`/servis/claims/${record.id}`)).text).toMatch(/data-when="kind" data-when-in="card"\s*>/)
  })

  it('düğme bilgiyi sorar: eksikse kutu yeniden açılır, doluysa durumla birlikte yazılır', async () => {
    const cause = await cmd<{ id: string }>('create-cause', { name: 'Eksik belge' })
    const record = await open()
    const page = `/servis/claims/${record.id}`
    const shown = (await client.get(page)).text
    expect(shown).toContain('id="ask-reject-reason"')
    expect(shown).toContain('ask_close_out: false')
    expect(shown).toMatch(/x-on:click="\$dispatch\((?:'|&#x27;|&#39;|&apos;)open-modal/)
    expect(shown).toContain('Eksik belge')

    const refused = await client.post(`${page}/reject`, { version: '1', reason: '', causeId: cause.id })
    expect(refused.status).toBe(422)
    expect(refused.text).toContain('ask_reject: true')
    await expect(cmd('reject-claim', { id: record.id, version: 1, reason: 'x', causeId: 'yok' })).rejects.toThrow(/Geçersiz girdi/)

    await client.post(`${page}/reject`, { version: '1', reason: 'Fiş okunmuyor', causeId: cause.id })
    const rejected = await harness.query<Claim>('servis.get-claim.v1', { id: record.id }, companyId)
    expect(rejected).toMatchObject({ status: 'rejected', reason: 'Fiş okunmuyor', causeId: cause.id })
    expect((await client.get(page)).text).toContain('Fiş okunmuyor')
    // Verilmeyen isteğe bağlı bilgi değişmez; boş gönderilen temizlenir ve zorunlu alan denetimine takılır.
    await expect(cmd('close-out-claim', { id: record.id, version: rejected.version, score: '' })).rejects.toThrow(/Puan/)
    expect(await cmd('close-out-claim', { id: record.id, version: rejected.version })).toMatchObject({ status: 'closed', score: 10 })
  })

  it('panoda bilgi isteyen düğme sürüklemeyle çalışmaz', async () => {
    const record = await open()
    const moved = await client.post(`/servis/claims/${record.id}/move`, { status: 'rejected' }, { accept: 'application/json' })
    expect(moved.status).toBe(422)
    expect(moved.text).toContain('bilgi ister')
  })

  it('onaylı ve satırlı belgede de sorulan değer yazılır; satır sınırı denetlenir', async () => {
    await expect(cmd('create-order', { name: 'F', lines: [{ qty: '0,5' }] })).rejects.toThrow()
    const order = await cmd('create-order', { name: 'F', lines: [{ qty: '1' }] })
    expect(await cmd('confirm-order', { id: order.id, version: 1, note: 'Uygun' }, admin)).toMatchObject({ status: 'confirmed', note: 'Uygun' })
  })

  it('menü grubu kayıtları ve ekranlarını bir arada tutar', async () => {
    const menu = (await client.get('/servis/claims')).text
    expect(menu).toContain('İşlemler')
    expect(menu).toContain('Kayıtlar')
  })
})
