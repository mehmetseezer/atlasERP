/** Module builder 5. dilim: sözleşmelerin okunması, erişim bayrakları ve kullanılamayan sözleşmeler. */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { parseApprovals, parseLookups, parsePanels } from '../src/access.ts'
import { leavesOf, readContracts } from '../src/contracts.ts'
import { run } from '../src/index.ts'

const ROOT = resolve(import.meta.dirname, '../../..')
let dir = ''
const out: string[] = []
const atlas = (...argv: string[]) => run(argv, { cwd: dir, out: (l) => out.push(l), err: (l) => out.push(l) })
const at = (path: string) => join(dir, 'addons/servis', path)

beforeAll(() => {
  mkdirSync(join(ROOT, 'var'), { recursive: true })
  dir = mkdtempSync(join(ROOT, 'var', 'cli-access-'))
  for (const id of ['base', 'contacts', 'product', 'finance'])
    cpSync(join(ROOT, 'addons', id), join(dir, 'addons', id), { recursive: true, filter: (src) => !src.includes('node_modules') })
  expect(atlas('module:new', 'servis', '--name', 'Servis')).toBe(0)
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('sözleşmeler', () => {
  it('komutun girdisini, seçeneklerini ve zorunluluğunu okur', () => {
    const { commands, slots } = readContracts(join(ROOT, 'addons/finance'))
    const invoice = commands.find((c) => c.name === 'finance.create-invoice.v1')!
    const leaves = new Map(leavesOf(invoice.input).map((l) => [l.path, l]))
    expect(leaves.get('partnerId')).toMatchObject({ required: true, shape: { kind: 'string' } })
    expect(leaves.get('lines[].accountRole')!.shape).toMatchObject({ kind: 'enum', values: expect.arrayContaining(['service']) })
    expect(slots.map((s) => s.name)).toContain('finance.invoice-panel')
  })

  it('contracts:list kullanılabilen ve kullanılamayan sözleşmeleri listeler', () => {
    expect(atlas('contracts:list', 'servis', '--json')).toBe(0)
    const c = JSON.parse(out.at(-1)!) as Record<'commands' | 'events' | 'slots', Array<{ name: string; blocked?: string }>>
    expect(c.commands.find((x) => x.name === 'finance.create-invoice.v1')).not.toHaveProperty('blocked')
    expect(c.events.map((x) => x.name)).toContain('finance.invoice-posted.v1')
    expect(c.slots.map((x) => x.name)).toContain('contacts.partner-panel')
    // finance, contacts'a bağımlı: contacts finance'i kullanırsa döngü olur.
    expect(atlas('contracts:list', 'contacts', '--json')).toBe(0)
    const own = JSON.parse(out.at(-1)!) as typeof c
    expect(own.commands.find((x) => x.name === 'finance.create-invoice.v1')?.blocked ?? 'listede yok').toMatch(/döngü|listede yok/)
    expect(atlas('contracts:list', 'yok')).toBe(2)
  })
})

describe('erişim bayrakları', () => {
  it('kısa biçimleri okur, bozuk biçimi örnekle reddeder', () => {
    expect(parseApprovals('confirm=amountTotal:USD,close')).toEqual({ confirm: { amount: 'amountTotal', currency: 'USD' }, close: {} })
    expect(parseLookups('partnerId.taxNumber=Vergi no')).toEqual([{ field: 'partnerId', source: 'taxNumber', label: 'Vergi no' }])
    expect(parsePanels('contacts.partner-panel:partnerId=refId=Fişler')).toEqual([
      { slot: 'contacts.partner-panel', input: 'partnerId', field: 'refId', title: 'Fişler' },
    ])
    expect(() => parseLookups('partnerId')).toThrow(/biçiminde/)
    expect(() => parsePanels('contacts.partner-panel')).toThrow(/biçiminde/)
  })

  it('README örneği üretilir; importlar adapters içinde kalır, bağımlılıklar manifeste yazılır', () => {
    const readme = readFileSync(join(ROOT, 'README.md'), 'utf8')
    const example = /npm run atlas -- (make:entity service order [\s\S]*?)\n```/.exec(readme)![1]!.replaceAll('\\\n', ' ')
    const argv = [...example.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]!)
    argv[1] = 'servis'
    expect(atlas(...argv), out.at(-1)).toBe(0)
    expect(atlas('module:validate', 'servis', '--strict'), out.join('\n')).toBe(0)
    const manifest = JSON.parse(readFileSync(at('module.json'), 'utf8')) as { dependencies: { required: object }; events: { subscribes: string[] } }
    expect(Object.keys(manifest.dependencies.required).sort()).toEqual(['base', 'contacts', 'finance'])
    expect(manifest.events.subscribes).toContain('finance.invoice-posted.v1')
    expect(readFileSync(at('application/order.ts'), 'utf8')).not.toMatch(/@atlas\/addon-/)
  })

  it('erişim kullanmayan kayıt ek dosya üretmez', () => {
    expect(atlas('make:entity', 'servis', 'plain', '--fields', 'name:text!=Ad')).toBe(0)
    for (const path of ['application/plain-links.ts', 'infrastructure/adapters/plain-actions.ts', 'infrastructure/adapters/plain-events.ts', 'infrastructure/adapters/plain-panels.ts'])
      expect(existsSync(at(path)), path).toBe(false)
  })
})
