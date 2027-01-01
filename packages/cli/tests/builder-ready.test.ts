/**
 * İş modülleri builder kalıbında kalır: her `make:*` komutu her iş modülüne parça ekleyebilir.
 * Yeni iş modülü eklenince MODULES listesine yazılır. base (platform ana verisi) ve example (Core
 * örneği) kapsam dışıdır.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { run } from '../src/index.ts'

const ROOT = resolve(import.meta.dirname, '../../..')
const MODULES = ['contacts', 'product', 'sales', 'stock', 'purchase', 'finance', 'accounting', 'edocument', 'crm', 'assets', 'hr', 'project', 'helpdesk', 'manufacturing', 'maintenance', 'quality', 'payroll', 'fleet', 'logistics', 'pos']

const COMMANDS: string[][] = [
  ['make:entity', 'zz-kart', '--plural', 'zz-kartlar', '--fields', 'code:code!=Kod,name:text!=Ad'],
  ['make:command', 'zz-close', '--permission', 'zz-kart.close'],
  ['make:query', 'zz-summary', '--permission', 'zz-kart.summary'],
  ['make:event', 'zz-closed', '--fields', 'kartId:text!'],
  ['make:migration', 'zz-index'],
  ['make:permission', 'zz-kart.export', '--label', 'Dışa aktar'],
]

describe('iş modülleri module builder ile genişletilebilir', () => {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-ready-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it.each(MODULES)('%s: bütün make:* komutları parça ekler', (id) => {
    cpSync(join(ROOT, 'addons', id), join(dir, 'addons', id), {
      recursive: true,
      filter: (path) => !path.includes('node_modules'),
    })
    const lines: string[] = []
    const io = { cwd: dir, out: (l: string) => lines.push(l), err: (l: string) => lines.push(l) }
    for (const [command, ...rest] of COMMANDS)
      expect(run([command!, id, ...rest], io), `${command} ${id}: ${lines.at(-1)}`).toBe(0)

    const read = (path: string) => readFileSync(join(dir, 'addons', id, path), 'utf8')
    // Üretilen işleyici modülün kendi tablo ifadesini ve tablo tipleri dosyasını kullanır.
    expect(read('index.ts')).toMatch(/zzCloseHandler\((?:deps\.)?t\),/)
    expect(read('index.ts')).toMatch(/\.\.\.zzKartCommandHandlers\((?:deps\.)?t\.zzKartlar\),/)
    const typesFile = /from '\.\.\/(\w+\.ts)'/.exec(read('application/commands/zz-close.ts'))![1]!
    expect(read(`application/${typesFile}`)).toContain('zzKartlar: ScopedTable<ZzKartRow>')
    // Kutucuk eklenince sorgu import edilir (import tek ya da çok satırlı olabilir).
    expect(read('presentation/http/controllers/workspace.controller.ts')).toMatch(
      /import \{[^}]*\bListZzKartlar\b[^}]*\} from '\.\.\/\.\.\/\.\.\/contracts\/index\.ts'/
    )
  })
})
