import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(import.meta.dirname, '..', '..', '..')
const map = JSON.parse(
  readFileSync(join(import.meta.dirname, '..', 'icons', 'map.json'), 'utf8')
) as Record<string, string>
const css = readFileSync(join(import.meta.dirname, '..', 'css', 'icons.css'), 'utf8')

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (['node_modules', 'public', 'build', 'dist', '.git', 'design'].includes(name)) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(edge|ts|js|json)$/.test(name) && !name.endsWith('.test.ts')) out.push(p)
  }
  return out
}

describe('ikon seti (Fluent UI System Icons)', () => {
  it('kodda kullanılan her ti-* adı map.json ve icons.css içinde tanımlı', () => {
    const used = new Set<string>()
    for (const dir of ['packages', 'apps', 'addons', 'core']) {
      for (const file of walk(join(root, dir))) {
        if (file.endsWith('map.json')) continue
        for (const m of readFileSync(file, 'utf8').matchAll(/\bti-([a-z0-9]+(?:-[a-z0-9]+)*)/g)) {
          if (m[1]) used.add(m[1])
        }
      }
    }
    used.delete('spin')
    const missing = [...used].filter((n) => !map[n] || !css.includes(`.ti-${n}{`))
    expect(missing).toEqual([])
  })
})
