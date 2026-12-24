import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadRegistry, resolveBlock } from '../src/index.ts'

const pkgRoot = fileURLToPath(new URL('..', import.meta.url))

function edgeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) return edgeFiles(full)
    return name.endsWith('.edge') ? [relative(pkgRoot, full)] : []
  })
}

describe('component registry', () => {
  const registry = loadRegistry()
  const entries = Object.entries(registry.components)

  it('points every entry at an existing partial on the ui disk', () => {
    for (const [key, entry] of entries) {
      expect(existsSync(join(pkgRoot, entry.file)), key).toBe(true)
      expect(entry.partial).toBe(`ui::${entry.file.replace(/^views\//, '').replace(/\.edge$/, '')}`)
      expect(registry.categories[entry.category], key).toBeDefined()
    }
  })

  it('registers every component and partial', () => {
    const registered = new Set(entries.map(([, entry]) => entry.file))
    const files = [...edgeFiles(join(pkgRoot, 'views/components')), ...edgeFiles(join(pkgRoot, 'views/partials'))]
    expect(files.filter((file) => !registered.has(file))).toEqual([])
  })

  it('shows every entry on the kitchen sink page', () => {
    const page = readFileSync(join(pkgRoot, 'views/kitchen_sink/index.edge'), 'utf8')
    expect(entries.map(([key]) => key).filter((key) => !page.includes(`'${key}'`))).toEqual([])
  })

  it('resolves the PDF block names through aliases', () => {
    expect(resolveBlock(registry, 'kpi-card')?.partial).toBe('ui::components/stat_card')
    expect(resolveBlock(registry, 'form-field')?.partial).toBe('ui::components/form_group')
    expect(resolveBlock(registry, 'data-table')?.partial).toBe('ui::components/data_table')
  })
})
