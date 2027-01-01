/**
 * Module builder iş modüllerinin hepsinde çalışır: her modülün geçici bir kopyasına süreçli bir
 * kayıt türü ve ona bağlı ikinci bir kayıt türü üretilir; üretilen kod tip denetiminden geçer,
 * modüller birlikte kurulur, kayıt açılır ve ekranlar gelir.
 */
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { run } from '@atlas/cli'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ROOT = resolve(import.meta.dirname, '../../..')
const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const MODULES = ['contacts', 'product', 'sales', 'stock', 'purchase', 'finance', 'accounting', 'edocument', 'assets', 'hr', 'project', 'helpdesk', 'manufacturing', 'maintenance', 'quality', 'payroll', 'fleet', 'logistics', 'pos']

describe('module builder · bütün iş modülleri', () => {
  let harness: HttpHarness
  let companyId = ''
  /** Tek oturum: giriş denemesi sınırı modül sayısından küçüktür */
  let client: CookieClient
  let tmp = ''

  beforeAll(async () => {
    mkdirSync(join(ROOT, 'var'), { recursive: true })
    tmp = mkdtempSync(join(ROOT, 'var', 'builder-modules-'))
    for (const id of ['base', ...MODULES])
      cpSync(join(ROOT, 'addons', id), join(tmp, 'addons', id), {
        recursive: true,
        filter: (path) => !path.includes('node_modules'),
      })
    const out: string[] = []
    const atlas = (...argv: string[]) => {
      const code = run(argv, { cwd: tmp, out: (l) => out.push(l), err: (l) => out.push(l) })
      expect(code, `${argv.join(' ')}: ${out.at(-1)}`).toBe(0)
    }
    for (const id of MODULES) {
      atlas(
        'make:entity',
        id,
        'zz-kart',
        '--plural',
        'zz-kartlar',
        '--label',
        'Deneme kartı',
        '--plural-label',
        'Deneme kartları',
        '--fields',
        'code:code!=Kod,name:text!=Ad,kind:select(a=A|b=B)=Tür,active:bool=Etkin',
        '--states',
        'draft=Taslak,done=Bitti',
        '--transitions',
        'finish=Bitir@Onay:draft>done'
      )
      atlas(
        'make:entity',
        id,
        'zz-alt',
        '--plural',
        'zz-altlar',
        '--label',
        'Alt kayıt',
        '--plural-label',
        'Alt kayıtlar',
        '--fields',
        'name:text!=Ad,kartId:relation(zz-kart)!=Kart'
      )
    }
    harness = await startHttpApp({
      installModules: ['base', ...MODULES],
      env: { ATLAS_ADDONS_PATH: join(tmp, 'addons') },
    })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
  }, 180_000)

  afterAll(async () => {
    await harness?.close()
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('üretilen kod tip denetiminden geçer', () => {
    const tsconfig = join(tmp, 'typecheck.json')
    writeFileSync(
      tsconfig,
      JSON.stringify({
        extends: join(ROOT, 'tsconfig.base.json'),
        include: MODULES.map((id) => `addons/${id}/**/*.ts`),
        exclude: ['**/node_modules/**', 'addons/*/tests/**'],
        compilerOptions: { noEmit: true },
      })
    )
    const tsc = spawnSync(process.execPath, [join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', tsconfig], {
      cwd: tmp,
      encoding: 'utf8',
    })
    expect(tsc.stdout + tsc.stderr).toBe('')
    expect(tsc.status).toBe(0)
  }, 180_000)

  it.each(MODULES)('%s: kayıt açılır, süreç ilerler, ekranlar gelir', async (id) => {
    const card = await harness.dispatch<{ id: string; version: number; status: string }>(
      `${id}.create-zz-kart.v1`,
      { code: 'k-1', name: 'Birinci kart', kind: 'a', active: true },
      companyId
    )
    expect(card).toMatchObject({ code: 'K-1', status: 'draft' })
    await harness.dispatch(`${id}.create-zz-alt.v1`, { name: 'Bağlı kayıt', kartId: card.id }, companyId)
    await harness.dispatch(`${id}.finish-zz-kart.v1`, { id: card.id, version: card.version }, companyId)
    const [after] = await harness.query<Array<{ status: string }>>(`${id}.list-zz-kartlar.v1`, {}, companyId)
    expect(after!.status).toBe('done')

    for (const [path, text] of [
      [`/${id}/workspace`, 'Deneme kartları'],
      [`/${id}/zz-kartlar`, 'K-1'],
      [`/${id}/zz-kartlar/new`, 'Deneme kartı'],
      [`/${id}/zz-altlar`, 'Bağlı kayıt'],
    ] as const) {
      const page = await client.get(path)
      expect(page.status, path).toBe(200)
      expect(page.text, path).toContain(text)
    }
  })
})
