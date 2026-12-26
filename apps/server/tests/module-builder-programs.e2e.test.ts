/**
 * Modül oluşturucu · hazır programlar (ADR-0059) ve alanlar arası kurallar (ADR-0058): galerideki her program üretilir,
 * tip denetiminden ve kendi testlerinden geçer, birlikte kurulur; kontrol, koşullu düğme ve düğmenin yazdığı alanlar
 * gerçek uygulamada çalışır.
 */
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { describeModule, inOrder, makeProgram, PROGRAM_TEMPLATES, readProgram, run } from '@atlas/cli'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ROOT = resolve(import.meta.dirname, '../../..')
const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const IDS = PROGRAM_TEMPLATES.map((t) => t.id)

describe('modül oluşturucu · hazır programlar', () => {
  let tmp = ''
  let harness: HttpHarness
  let client: CookieClient
  let companyId = ''
  const node = (...args: string[]) => {
    const r = spawnSync(process.execPath, args, { cwd: tmp, encoding: 'utf8' })
    return { ok: r.status === 0, output: r.stdout + r.stderr }
  }
  const send = <R = { id: string; version: number; status: string }>(command: string, input: object) => harness.dispatch<R>(command, input, companyId)
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date())

  beforeAll(async () => {
    mkdirSync(join(ROOT, 'var'), { recursive: true })
    tmp = mkdtempSync(join(ROOT, 'var', 'builder-programs-'))
    cpSync(join(ROOT, 'addons/base'), join(tmp, 'addons/base'), { recursive: true, filter: (src) => !src.includes('node_modules') })
    writeFileSync(join(tmp, 'typecheck.json'), JSON.stringify({ extends: join(ROOT, 'tsconfig.base.json'), include: IDS.map((id) => `addons/${id}/**/*.ts`), compilerOptions: { noEmit: true } }))
    for (const { id, name, description, iconShape, iconColor, entities } of PROGRAM_TEMPLATES) {
      // Arayüzden gelen istek gibi: JSON'a çevrilip okunur.
      const program = readProgram(JSON.parse(JSON.stringify({ module: { id, name, description, iconShape, iconColor }, entities, overview: true })))
      const plan = makeProgram({ root: tmp, program })
      expect(existsSync(join(tmp, 'addons', id))).toBe(false)
      plan.apply()
    }
    harness = await startHttpApp({ installModules: ['base', ...IDS], env: { ATLAS_ADDONS_PATH: join(tmp, 'addons') } })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    await client.get('/')
  }, 180_000)

  afterAll(async () => {
    await harness?.close()
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it.each(IDS)('%s: her listesi, yeni kayıt formu ve genel bakış sayfası açılır', async (id) => {
    const { entities } = describeModule(join(tmp, 'addons'), id)
    for (const e of entities) {
      const { plural } = JSON.parse(readFileSync(join(tmp, 'addons', id, 'builder', `${e.name}.json`), 'utf8')) as { plural: string }
      const list = await client.get(`/${id}/${plural}`)
      expect(list.status, `${id}/${plural}`).toBe(200)
      expect(list.text).toContain(e.pluralLabel)
      expect((await client.get(`/${id}/${plural}/new`)).status, `${id}/${plural}/new`).toBe(200)
    }
    const overview = await client.get(`/${id}/pages/genel-bakis`)
    expect(overview.status).toBe(200)
    expect(overview.text).toContain('Genel bakış')
  }, 60_000)

  it('tarih sırası kaydederken denetlenir; ekranda ne yapılacağını söyler', async () => {
    const esya = await send('odunc.create-esya.v1', { barkod: 'B1', ad: 'Sözlük', tur: 'kitap' })
    const uye = await send('odunc.create-uye.v1', { ad: 'Deniz' })
    const loan = { esyaId: esya.id, uyeId: uye.id, verilisTarihi: '2026-03-10' }
    await expect(send('odunc.create-odunc.v1', { ...loan, donusTarihi: '2026-03-01' })).rejects.toThrow('Dönüş tarihi Veriliş tarihinden önce olamaz.')
    const refused = await client.post('/odunc/oduncler', { ...loan, donusTarihi: '2026-03-01' })
    expect(refused.status).toBe(422)
    expect(refused.text).toMatch(/Dönüş tarihi.*Veriliş tarihi/)
    const ok = await send('odunc.create-odunc.v1', { ...loan, donusTarihi: '2026-03-20' })
    // Düzenlemede de geçerli
    await expect(send('odunc.update-odunc.v1', { ...loan, id: ok.id, version: ok.version, donusTarihi: '2026-03-01' })).rejects.toThrow('Dönüş tarihi Veriliş tarihinden önce olamaz.')
  })

  it('düğme basıldığında bugünü ve basan kişiyi yazar', async () => {
    const esya = await send('odunc.create-esya.v1', { barkod: 'B2', ad: 'Atlas', tur: 'kitap' })
    const uye = await send('odunc.create-uye.v1', { ad: 'Umut' })
    const loan = await send('odunc.create-odunc.v1', { esyaId: esya.id, uyeId: uye.id, verilisTarihi: '2026-03-10', donusTarihi: '2026-03-20' })
    const page = await client.post(`/odunc/oduncler/${loan.id}/iade-al`, { version: String(loan.version) })
    expect(page.status).toBeLessThan(400)
    const after = await harness.query<{ status: string; iadeTarihi: string; iadeAlanId: string }>('odunc.get-odunc.v1', { id: loan.id }, companyId)
    expect(after).toMatchObject({ status: 'iade', iadeTarihi: today })
    expect(after.iadeAlanId).not.toBe('')
  })

  it('koşulu sağlanmayan düğme çalışmaz ve nedenini söyler; sağlanınca çalışır', async () => {
    const kurs = await send('egitim.create-kurs.v1', { kod: 'K1', ad: 'Resim' })
    const ogrenci = await send('egitim.create-ogrenci.v1', { ad: 'Ada' })
    const input = { ogrenciId: ogrenci.id, kursId: kurs.id, kayitTarihi: '2026-03-10' }
    const kayit = await send('egitim.create-kurs-kaydi.v1', input)
    await expect(send('egitim.onayla-kurs-kaydi.v1', { id: kayit.id, version: kayit.version })).rejects.toThrow('Önce ücreti girip kaydedin.')
    const paid = await send('egitim.update-kurs-kaydi.v1', { ...input, id: kayit.id, version: kayit.version, ucret: '1500' })
    expect(await send('egitim.onayla-kurs-kaydi.v1', { id: paid.id, version: paid.version })).toMatchObject({ status: 'aktif' })
  })

  it('kayıtlar bağlandıkları kayıttan sonra üretilir; döngü ve aynı ad anlaşılır biçimde reddedilir', () => {
    const field = (target: string) => ({ name: `${target}Id`, type: 'relation', target, label: target })
    const e = (name: string, ...targets: string[]) => ({ version: 1 as const, name, fields: [{ name: 'ad', type: 'text' }, ...targets.map(field)] })
    expect(inOrder([e('c', 'b'), e('b', 'a'), e('a', 'a')]).map((x) => x.name)).toEqual(['a', 'b', 'c'])
    expect(() => inOrder([e('a', 'b'), e('b', 'a')])).toThrow(/döngüyle bağlı: a → b → a/)
    expect(() => inOrder([e('a'), e('a')])).toThrow(/aynı adda iki/)
    expect(() => makeProgram({ root: tmp, program: { module: { id: 'servis' }, entities: [e('a')] } })).toThrow(/zaten var/)
    expect(() => makeProgram({ root: tmp, program: { module: { id: '../x' }, entities: [e('a')] } })).toThrow(/modül kimliği/)
  })

  // Eş zamanlı çalışan alt süreçler bağlantıyı boşta bırakır; HTTP testlerinden sonra durur.
  it('üretilen kod tip denetiminden, kendi testlerinden ve modül denetiminden geçer', () => {
    expect(node(join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', join(tmp, 'typecheck.json')).output).toBe('')
    writeFileSync(join(tmp, 'vitest.config.mjs'), 'export default {}\n')
    const vitest = node(join(ROOT, 'node_modules/vitest/vitest.mjs'), 'run', '--root', tmp, ...IDS.map((id) => `addons/${id}/`))
    expect(vitest.ok, vitest.output).toBe(true)
    const out: string[] = []
    for (const id of IDS) expect(run(['module:validate', id, '--strict'], { cwd: tmp, out: (l) => out.push(l), err: (l) => out.push(l) }), out.join('\n')).toBe(0)
  }, 180_000)
})
