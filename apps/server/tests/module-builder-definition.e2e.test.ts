/**
 * Module builder · kayıtlı tanım: numara serisi, varsayılan değer, hazır kayıtlar ve modül ayarları.
 * Modül var/ altında geçici bir addons köküne üretilir, tip denetiminden geçer, kurulur ve çalışır.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { run } from '@atlas/cli'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ROOT = resolve(import.meta.dirname, '../../..')
const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Ticket {
  id: string
  no: string
  subject: string
  version: number
}
interface Settings {
  autoClose: boolean
  closeAfter: number | null
  limit: string
  channel: string
  note: string
  version: number
}

describe('module builder · tanım dosyası, numara, hazır kayıt, ayarlar', () => {
  let tmp = ''
  let harness: HttpHarness
  let companyId = ''
  const out: string[] = []
  const atlas = (...argv: string[]) => run(argv, { cwd: tmp, out: (l) => out.push(l), err: (l) => out.push(l) })
  const read = (path: string) => readFileSync(join(tmp, 'addons/servis', path), 'utf8')
  const cmd = <T>(name: string, input: unknown) => harness.dispatch<T>(`servis.${name}.v1`, input, companyId)
  const ask = <T>(name: string, input: unknown = {}) => harness.query<T>(`servis.${name}.v1`, input, companyId)

  beforeAll(async () => {
    mkdirSync(join(ROOT, 'var'), { recursive: true })
    tmp = mkdtempSync(join(ROOT, 'var', 'builder-definition-'))
    const ok = (...argv: string[]) => expect(atlas(...argv), `${argv.join(' ')}: ${out.at(-1)}`).toBe(0)
    ok('module:new', 'servis', '--name', 'Servis')
    ok(
      'make:entity',
      'servis',
      'ticket',
      '--label',
      'Talep',
      '--plural-label',
      'Talepler',
      '--fields',
      'no:number(TL-{YYYY}-{SEQ:5})=Talep no,subject:text!=Konu,priority:select(low=Düşük|high=Yüksek)!~high=Öncelik,openedOn:date~today=Açılış,billable:bool~true=Ücretli',
      '--states',
      'open=Açık,closed=Kapalı',
      '--transitions',
      'close=Kapat:open>closed'
    )
    // Tanım dosyasından üretim: etiketteki virgül ve parantez komut satırı sözdizimine takılmaz.
    writeFileSync(
      join(tmp, 'topic.json'),
      JSON.stringify({
        version: 1,
        name: 'topic',
        label: 'Konu başlığı',
        pluralLabel: 'Konu başlıkları',
        fields: [
          { name: 'code', type: 'code', required: true, label: 'Kod' },
          { name: 'name', type: 'text', required: true, label: 'Ad (kısa, açık)' },
          { name: 'days', type: 'int', label: 'Süre' },
          { name: 'active', type: 'bool', default: 'true' },
        ],
        seeds: [
          { code: 'ARIZA', name: "Arıza 'acil'", days: '2', active: 'true' },
          { code: 'BAKIM', name: 'Bakım', active: 'true' },
        ],
      })
    )
    ok('make:entity', 'servis', '--from', 'topic.json')
    ok(
      'make:settings',
      'servis',
      '--fields',
      'autoClose:bool~true=Kendiliğinden kapat,closeAfter:int=Kapanma günü,limit:money!~100.5=Tutar sınırı,channel:select(mail=E-posta|phone=Telefon)!~mail=Kanal,note:text=Not'
    )
    harness = await startHttpApp({
      installModules: ['base', 'servis'],
      env: { ATLAS_ADDONS_PATH: `${join(ROOT, 'addons')},${join(tmp, 'addons')}` },
    })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
  }, 120_000)

  afterAll(async () => {
    await harness?.close()
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('üretilen kod tip denetiminden ve module:validate --strict denetiminden geçer', () => {
    const tsconfig = join(tmp, 'typecheck.json')
    writeFileSync(
      tsconfig,
      JSON.stringify({
        extends: join(ROOT, 'tsconfig.base.json'),
        include: ['addons/**/*.ts'],
        compilerOptions: { noEmit: true },
      })
    )
    const tsc = spawnSync(process.execPath, [join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', tsconfig], {
      cwd: tmp,
      encoding: 'utf8',
    })
    expect(tsc.stdout + tsc.stderr).toBe('')
    expect(atlas('module:validate', 'servis', '--strict'), out.join('\n')).toBe(0)
  }, 120_000)

  it('üretilen birim testleri geçer', () => {
    // Boş ayar: depo kökündeki vitest ayarı geçici köke uygulanmaz.
    writeFileSync(join(tmp, 'vitest.config.mjs'), 'export default {}\n')
    const vitest = spawnSync(process.execPath, [join(ROOT, 'node_modules/vitest/vitest.mjs'), 'run', '--root', tmp], {
      cwd: tmp,
      encoding: 'utf8',
    })
    expect(vitest.status, vitest.stdout + vitest.stderr).toBe(0)
  }, 60_000)

  it('kaydedilen tanımdan aynı kod yeniden üretilir', () => {
    const files = ['contracts/ticket.ts', 'application/ticket.ts', 'resources/views/tickets/form.edge']
    const before = files.map(read)
    const again = mkdtempSync(join(ROOT, 'var', 'builder-again-'))
    try {
      const io = { cwd: again, out: () => {}, err: (l: string) => out.push(l) }
      expect(run(['module:new', 'servis', '--name', 'Servis'], io)).toBe(0)
      const from = join(tmp, 'addons/servis/builder/ticket.json')
      expect(run(['make:entity', 'servis', '--from', from], io), out.at(-1)).toBe(0)
      expect(files.map((f) => readFileSync(join(again, 'addons/servis', f), 'utf8'))).toEqual(before)
    } finally {
      rmSync(again, { recursive: true, force: true })
    }
  })

  it('numara kaydedince sırayla verilir, güncellemede değişmez, girdiden alınmaz', async () => {
    const year = new Date().getFullYear()
    const input = { subject: 'Yazıcı çalışmıyor', priority: 'low' }
    const first = await cmd<Ticket>('create-ticket', input)
    const second = await cmd<Ticket>('create-ticket', { ...input, no: 'ELLE-1' }).catch((e: Error) => e)
    expect(first.no).toBe(`TL-${year}-00001`)
    if (!(second instanceof Error)) expect(second.no).toBe(`TL-${year}-00002`)
    const updated = await cmd<Ticket>('update-ticket', { ...input, id: first.id, version: 1, subject: 'Yeni konu' })
    expect(updated).toMatchObject({ no: first.no, subject: 'Yeni konu', version: 2 })
  })

  it('hazır kayıtlar düğmeyle bir kez eklenir; değiştirilen kayda dokunulmaz', async () => {
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    expect((await client.get('/servis/topics')).text).toContain('Hazır kayıtları ekle')
    expect((await client.post('/servis/topics/defaults')).status).toBe(303)
    const list =
      await ask<Array<{ id: string; code: string; name: string; days: number | null; active: boolean }>>('list-topics')
    expect(list).toMatchObject([
      { code: 'ARIZA', name: "Arıza 'acil'", days: 2, active: true },
      { code: 'BAKIM', days: null },
    ])
    await cmd('update-topic', { id: list[1]!.id, version: 1, code: 'BAKIM', name: 'Yıllık bakım' })
    expect(await cmd('load-default-topics', {})).toEqual({ added: 0 })
    expect((await ask<Array<{ name: string }>>('list-topics'))[1]!.name).toBe('Yıllık bakım')
    expect((await client.get('/servis/topics')).text).not.toContain('Hazır kayıtları ekle')
  })

  it('yeni kayıt formu varsayılanlarla açılır, numara alanı elle girilmez', async () => {
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    const page = await client.get('/servis/tickets/new')
    expect(page.status).toBe(200)
    expect(page.text).toContain('Kaydedince verilir')
    expect(page.text).toMatch(/<option[^>]*value="high"[^>]*selected|selected[^>]*value="high"/)
    expect(page.text).toMatch(/name="billable"[^>]*checked|checked[^>]*name="billable"/)
    expect(page.text).toContain(new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' }))
  })

  it('ayarlar: varsayılanla okunur, ekrandan kaydedilir, eski sürüm reddedilir', async () => {
    expect(await ask<Settings>('get-settings')).toEqual({
      autoClose: true,
      closeAfter: null,
      limit: '100.5',
      channel: 'mail',
      note: '',
      version: 0,
    })
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    expect((await client.get('/servis/settings')).text).toContain('Servis ayarları')
    const form = { version: '0', closeAfter: '7', limit: '250,75', channel: 'phone', note: 'x' }
    expect((await client.post('/servis/settings', form)).status).toBe(303)
    expect(await ask<Settings>('get-settings')).toEqual({
      autoClose: false,
      closeAfter: 7,
      limit: '250.75',
      channel: 'phone',
      note: 'x',
      version: 1,
    })
    const stale = await client.post('/servis/settings', form)
    expect(stale.status).toBe(422)
    expect(stale.text).toContain('Ayarlar siz düzenlerken değişti')
    expect((await client.post('/servis/settings', { ...form, version: '1', limit: '' })).status).toBe(422)
  })

  it('hatalı tanımı dosya yazmadan reddeder', () => {
    const bad = (spec: string) => {
      out.length = 0
      expect(atlas('make:entity', 'servis', 'x-y', '--fields', spec), spec).toBe(2)
      return out.join('\n')
    }
    expect(bad('no:number(TL)=No,a:text')).toContain('{SEQ}')
    expect(bad('no:number({MM}-{SEQ})=No,a:text')).toContain('yıl da olmalı')
    expect(bad('a:select(x=X|y=Y)~z')).toContain('uygun değil')
    expect(bad('a:int~on')).toContain('tam sayı')
    writeFileSync(join(tmp, 'bad.json'), JSON.stringify({ version: 1, name: 'x-y', fields: [], renk: 'mavi' }))
    expect(atlas('make:entity', 'servis', '--from', 'bad.json')).toBe(2)
    expect(out.at(-1)).toContain('bilinmeyen anahtar "renk"')
    expect(atlas('make:settings', 'servis', '--fields', 'a:text')).toBe(2)
    expect(out.at(-1)).toContain('zaten var')
  })
})
