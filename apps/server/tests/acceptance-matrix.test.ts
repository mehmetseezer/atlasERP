/**
 * Kabul kriteri izlenebilirliği (Modül Kitapçığı 02 · Test ve kabul):
 * docs/acceptance/matrix.json, kitapçık kaynağındaki her "Kabul kriterleri"
 * maddesini en az bir teste bağlar ya da neden bekletildiğini yazar.
 * Kitapçığa madde eklenir, test adı değişir veya silinirse bu test kırılır.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

interface Criterion {
  readonly tests?: readonly string[]
  readonly pending?: string
  readonly note?: string
}
interface ModuleEntry {
  readonly source: string
  readonly criteria: Readonly<Record<string, Criterion>>
}

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const matrix = JSON.parse(readFileSync(join(root, 'docs/acceptance/matrix.json'), 'utf8')) as Record<
  string,
  ModuleEntry | string
>
const modules = Object.entries(matrix).filter((e): e is [string, ModuleEntry] => typeof e[1] === 'object')

/** Kitapçık kaynağındaki "## Kabul kriterleri" bölümünün numaralı maddeleri. */
function criteriaIn(source: string): string[] {
  const text = readFileSync(join(root, source), 'utf8')
  const start = text.search(/^##\s+Kabul kriterleri\s*$/m)
  if (start < 0) return []
  const rest = text.slice(start).split('\n').slice(1)
  const end = rest.findIndex((l) => /^#{1,2}\s/.test(l))
  return (end < 0 ? rest : rest.slice(0, end)).flatMap((l) => /^(\d+)\.\s/.exec(l)?.[1] ?? [])
}

describe('kabul kriteri → test eşlemesi', () => {
  it('on yedi modül eşlemede', () => {
    expect(modules.map(([name]) => name)).toEqual(['base', 'contacts', 'product', 'stock', 'sales', 'purchase', 'finance', 'accounting', 'edocument', 'assets', 'hr', 'project', 'helpdesk', 'manufacturing', 'maintenance', 'quality', 'payroll', 'fleet', 'pos'])
  })

  for (const [name, entry] of modules) {
    it(`${name}: kitapçıktaki her madde eşlenmiş, eşlenen testler var`, () => {
      const expected = criteriaIn(entry.source)
      expect(expected.length).toBeGreaterThan(0)
      expect(Object.keys(entry.criteria)).toEqual(expected)
      const files = new Map<string, string>()
      for (const [no, c] of Object.entries(entry.criteria)) {
        expect(c.tests?.length || c.pending, `${name} #${no}: test ya da bekleme nedeni yok`).toBeTruthy()
        for (const ref of c.tests ?? []) {
          const [file, fragment] = ref.split('::') as [string, string | undefined]
          expect(fragment, `${name} #${no}: '${ref}' dosya::ad biçiminde değil`).toBeTruthy()
          if (!files.has(file)) files.set(file, readFileSync(join(root, file), 'utf8'))
          expect(files.get(file)!.includes(fragment!), `${name} #${no}: '${fragment}' ${file} içinde yok`).toBe(true)
        }
      }
    })
  }
})
