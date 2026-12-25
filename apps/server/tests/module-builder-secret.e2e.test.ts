/**
 * Module builder · gizli alan (ADR-0017): şifreli kolon, maskeli gösterim, izinli ve denetimli görüntüleme, tam arama;
 * var olan metin alanının sonradan gizliye çevrilmesi. Üretilen kod tip denetiminden ve kendi testlerinden geçer.
 */
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { run } from '@atlas/cli'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ROOT = resolve(import.meta.dirname, '../../..')
const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const [TCKN, OTHER] = ['10000000146', '10000000078']
const IBAN = 'TR330006100519786457841326'
const MASKED = { nationalId: '*********46', iban: `${'*'.repeat(22)}1326`, passportNo: '********67' }

interface Guest {
  id: string
  version: number
  status: string
  name: string
  nationalId: string
  iban: string
  passportNo: string
}

const GUEST = {
  version: 1, name: 'guest', label: 'Misafir', pluralLabel: 'Misafirler',
  fields: [
    { name: 'name', type: 'text', required: true, label: 'Ad' },
    { name: 'foreigner', type: 'bool', label: 'Yabancı' },
    { name: 'nationalId', type: 'secret', format: 'tckn', required: true, label: 'TCKN' },
    { name: 'iban', type: 'secret', format: 'iban', label: 'IBAN' },
    { name: 'passportNo', type: 'secret', format: 'text', label: 'Pasaport no', showWhen: { field: 'foreigner', values: ['true'], required: true } },
  ],
  states: [{ id: 'draft', label: 'Taslak' }, { id: 'checked', label: 'Denetlendi' }],
  transitions: [{ id: 'check', label: 'Denetle', from: ['draft'], to: 'checked', requireFields: ['iban'] }],
  timeline: true,
  export: true,
}
/** Durumsuz, geçmişsiz ve hazır kayıtlı en yalın hâl; TCKN önce düz metindir, sonra gizliye çevrilir. */
const PERSON = {
  version: 1, name: 'person', label: 'Kişi', pluralLabel: 'Kişiler',
  fields: [
    { name: 'code', type: 'code', required: true, label: 'Kod' },
    { name: 'name', type: 'text', required: true, label: 'Ad' },
    { name: 'nationalId', type: 'text', label: 'TCKN' },
  ],
  seeds: [{ code: 'A', name: 'Hazır' }],
}

describe('module builder · gizli alan', () => {
  let tmp = ''
  let harness: HttpHarness
  let client: CookieClient
  let companyId = ''
  const out: string[] = []
  const atlas = (...argv: string[]) => run(argv, { cwd: tmp, out: (l) => out.push(l), err: (l) => out.push(l) })
  const node = (...args: string[]) => {
    const r = spawnSync(process.execPath, args, { cwd: tmp, encoding: 'utf8' })
    return { ok: r.status === 0, output: r.stdout + r.stderr }
  }
  const make = (definition: object, ...flags: string[]) => {
    writeFileSync(join(tmp, 'tanim.json'), JSON.stringify(definition))
    expect(atlas('make:entity', 'servis', '--from', join(tmp, 'tanim.json'), ...flags), out.at(-1)).toBe(0)
  }
  const cmd = <T = Guest>(name: string, input: unknown, as?: string) => harness.dispatch<T>(`servis.${name}.v1`, input, companyId, as)
  const open = (over: object = {}) => cmd('create-guest', { name: 'Ali', nationalId: TCKN, iban: 'tr33 0006 1005 1978 6457 8413 26', ...over })
  const reveal = (id: string) => cmd<Record<string, string>>('reveal-guest', { id })
  const sql = <T>(query: string) => {
    const db = new Database(harness.dbFile, { readonly: true })
    try {
      return db.prepare(query).all() as T[]
    } finally {
      db.close()
    }
  }

  beforeAll(async () => {
    mkdirSync(join(ROOT, 'var'), { recursive: true })
    tmp = mkdtempSync(join(ROOT, 'var', 'builder-secret-'))
    cpSync(join(ROOT, 'addons/base'), join(tmp, 'addons/base'), { recursive: true, filter: (src) => !src.includes('node_modules') })
    expect(atlas('module:new', 'servis', '--name', 'Servis')).toBe(0)
    make(GUEST)
    make(PERSON)
    // Sahiplik, satır ve özel alanla birlikte üretilen kod da tip denetiminden geçer.
    make({
      version: 1, name: 'stay', label: 'Konaklama', pluralLabel: 'Konaklamalar',
      fields: [{ name: 'ownerId', type: 'relation', required: true, target: 'base.user', label: 'Sorumlu', default: 'me' }, { name: 'iban', type: 'secret', format: 'iban', required: true, label: 'IBAN' }],
      lines: { fields: [{ name: 'night', type: 'date', required: true, label: 'Gece' }] },
      ownership: { field: 'ownerId' },
      customFields: true,
    })
    make({ ...PERSON, fields: [...PERSON.fields.slice(0, 2), { name: 'nationalId', type: 'secret', format: 'tckn', label: 'TCKN' }, { name: 'iban', type: 'secret', format: 'iban', label: 'IBAN' }] }, '--update')
    harness = await startHttpApp({ installModules: ['base', 'servis'], env: { ATLAS_ADDONS_PATH: join(tmp, 'addons') } })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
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

  it('kolonda şifreli durur; kayıt, liste, form ve CSV maskeli gösterir', async () => {
    const guest = await open({ foreigner: true, passportNo: 'U1234567' })
    expect(guest).toMatchObject(MASKED)
    const [row] = sql<Record<string, string>>(`SELECT national_id, iban, passport_no, national_id_index FROM servis_guests WHERE id = '${guest.id}'`)
    for (const column of ['national_id', 'iban', 'passport_no']) expect(row![column]).toMatch(/^enc1:/)
    expect(row!.national_id_index).toBeTruthy()
    for (const path of ['/servis/guests', `/servis/guests/${guest.id}`, '/servis/guests/export']) {
      const { status, text } = await client.get(path)
      expect(status, path).toBe(200)
      expect(text, path).toContain(MASKED.nationalId)
      expect(text, path).not.toContain(TCKN)
    }
  })

  it('biçimi denetler; koşullu gizli alan görünüyorsa zorunludur', async () => {
    await expect(open({ nationalId: '12345678901' })).rejects.toThrow(/Geçersiz girdi/)
    await expect(open({ nationalId: '' })).rejects.toThrow(/Geçersiz girdi/)
    await expect(open({ iban: 'TR00' })).rejects.toThrow(/Geçersiz girdi/)
    await expect(open({ foreigner: true })).rejects.toThrow(/Geçersiz girdi/)
    await expect(open({ nationalId: MASKED.nationalId })).rejects.toThrow(/Geçersiz girdi/)
  })

  it('formdan maskeli dönen değer korunur, yenisi yazılır, boşaltılan silinir', async () => {
    const guest = await open()
    const page = `/servis/guests/${guest.id}`
    const form = { name: 'Ali Veli', nationalId: MASKED.nationalId, iban: MASKED.iban, passportNo: '' }
    expect((await client.post(page, { ...form, version: '1' })).status).toBe(303)
    expect(await reveal(guest.id)).toEqual({ nationalId: TCKN, iban: IBAN, passportNo: '' })

    expect((await client.post(page, { ...form, nationalId: '*********99', version: '2' })).status).toBe(422)
    expect((await client.post(page, { ...form, nationalId: OTHER, iban: '', version: '2' })).status).toBe(303)
    expect(await reveal(guest.id)).toEqual({ nationalId: OTHER, iban: '', passportNo: '' })
    await expect(cmd('check-guest', { id: guest.id, version: 3 })).rejects.toThrow(/IBAN/)

    const changes = sql<{ changes: string }>(`SELECT changes FROM core_audit_log WHERE action = 'servis.update-guest.v1' AND resource_id = '${guest.id}' ORDER BY seq`).map((x) => x.changes)
    expect(changes[1]).toContain('iban')
    expect(changes.join()).not.toMatch(new RegExp(`${TCKN}|${OTHER}|${IBAN}|\\*\\*`))
  })

  it('açık değer ayrı izinle, POST ile görünür ve denetim kaydına yazılır', async () => {
    const guest = await open()
    const page = `/servis/guests/${guest.id}`
    expect((await client.get(page)).text).toContain('Gizli alanları göster')
    const shown = await client.post(`${page}/reveal`, {})
    expect(shown.status).toBe(200)
    expect(shown.text).toContain(TCKN)
    expect(shown.text).not.toContain('Gizli alanları göster')
    expect(sql(`SELECT id FROM core_audit_log WHERE action = 'servis.reveal-guest.v1' AND resource_id = '${guest.id}'`)).toHaveLength(1)
    expect((await client.get(page)).text).not.toContain(TCKN)

    const role = await harness.dispatch<{ id: string }>('base.create-role.v1', { name: 'Resepsiyon', permissions: ['servis.guest.read', 'servis.guest.update'] }, companyId)
    const clerk = await harness.dispatch<{ id: string }>('base.create-user.v1', { name: 'Resepsiyon', email: 'resepsiyon@acme.test', password: ADMIN.password, roleIds: [role.id] }, companyId)
    await expect(cmd('reveal-guest', { id: guest.id }, clerk.id)).rejects.toThrow(/yetkiniz yok/)
    expect(await cmd('update-guest', { ...guest, name: 'Yeni ad' }, clerk.id)).toMatchObject({ name: 'Yeni ad', nationalId: MASKED.nationalId })
    expect((await reveal(guest.id)).nationalId).toBe(TCKN)
  })

  it('liste tam değerle süzülür, bir parçasıyla süzülmez', async () => {
    const total = async (field: string, term: string) => (await harness.query<{ total: number }>('servis.page-guests.v1', { grid: { field, term } }, companyId)).total
    const all = sql<{ n: number }>(`SELECT count(*) n FROM servis_guests WHERE iban <> ''`)[0]!.n
    expect(await total('iban', 'TR33 0006 1005 1978 6457 8413 26')).toBe(all)
    expect(await total('nationalId', OTHER)).toBe(1)
    expect(await total('nationalId', OTHER.slice(0, 6))).toBe(0)
  })

  it('metin alanı gizliye çevrilir; indeks kolonu eklenir, geri dönüş reddedilir', async () => {
    const dir = join(tmp, 'addons/servis/infrastructure/migrations')
    const migration = readFileSync(join(dir, readdirSync(dir).find((f) => f.includes('_update_'))!), 'utf8')
    expect(migration).toContain('ADD COLUMN national_id_index TEXT;')
    expect(migration).not.toContain('ADD COLUMN national_id TEXT')
    const person = await cmd<{ id: string; nationalId: string }>('create-person', { code: 'B', name: 'Ayşe', nationalId: TCKN })
    expect(person.nationalId).toBe(MASKED.nationalId)
    writeFileSync(join(tmp, 'geri.json'), JSON.stringify(PERSON))
    expect(atlas('make:entity', 'servis', '--from', join(tmp, 'geri.json'), '--update')).not.toBe(0)
  })
})
