/** Canlı ekranlar (PDF 14.5): yayımlanan her olayı bir ekran dinler, dinlenen her olay gerçekten yayımlanır. */
import { globSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))

interface Manifest {
  events?: { publishes?: Array<{ name: string; realtime?: boolean }> }
}

describe('Canlı ekranlar', () => {
  it('realtime olaylarla ekranların dinlediği olaylar aynıdır', () => {
    const published = globSync('addons/*/module.json', { cwd: ROOT }).flatMap((file) =>
      ((JSON.parse(readFileSync(`${ROOT}${file}`, 'utf8')) as Manifest).events?.publishes ?? []).filter((e) => e.realtime).map((e) => e.name)
    )
    const listened = new Set<string>()
    for (const file of globSync('addons/*/resources/views/**/*.edge', { cwd: ROOT }))
      for (const [, module, events] of readFileSync(`${ROOT}${file}`, 'utf8').matchAll(/components\/realtime', \{ module: '([^']+)', events: \[([^\]]*)\]/g))
        for (const [, name] of events!.matchAll(/'([^']+)'/g)) {
          expect(name!.startsWith(`${module}.`), `${file}: ${name} başka modülün kanalında`).toBe(true)
          listened.add(name!)
        }
    expect(published.length).toBeGreaterThan(20)
    expect([...listened].sort()).toEqual(published.sort())
  })
})
