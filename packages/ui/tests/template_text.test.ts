/** Şablon metinlerinin derlenirken çeviriye bağlanması (ADR-0064). */
import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from 'acorn'
import { Edge } from 'edge.js'
import { describe, expect, it } from 'vitest'
import { markTemplate, templateMessages } from '../server/index.js'

const ROOT = join(import.meta.dirname, '..', '..', '..')

describe('markTemplate', () => {
  it('etiket arası metni, öznitelikleri ve ifadeleri tek cümle olarak çevirir', () => {
    expect(markTemplate('<th>Kod</th>')).toBe("<th>{{ __('Kod') }}</th>")
    expect(markTemplate('<p>Toplam {{ total }} kayıt</p>')).toBe("<p>{{ __('Toplam {total} kayıt', { total: total }) }}</p>")
    expect(markTemplate('<a title="Kaydı sil" class="ax-btn">x</a>')).toBe(`<a title="{{ __('Kaydı sil') }}" class="ax-btn">x</a>`)
    expect(templateMessages("{{ paid ? 'Ödendi' : `Kalan ${rest} gün` }}")).toEqual(['Ödendi', 'Kalan {rest} gün'])
  })

  it('birleştirilen metin tek ileti olur; parantezli ve toplamalı baş bölüm bozulmaz', () => {
    expect(markTemplate("{{ rows.length + ' kayıt bulundu.' }}")).toMatch(/^\{\{ __\('\{\w+\} kayıt bulundu\.', \{ \w+: rows\.length \}\) \}\}$/)
    const head = markTemplate("{{ (done ? done + ' kayıt açıldı, ' : '') + failed.length + ' kayıt açılamadı.' }}")
    expect(() => parse(head.slice(2, -2), { ecmaVersion: 'latest' })).not.toThrow()
    expect(templateMessages("{{ (a + b) + (c + d) + ' gün kaldı' }}")).toHaveLength(1)
    const sum = markTemplate("{{ (a + b) + (c + d) + ' gün kaldı' }}")
    expect(sum).toContain('(a + b) + (c + d)')
  })

  it('kod, karşılaştırılan değer ve translate="no" bölümü çevrilmez', () => {
    expect(templateMessages("@if(status === 'Taslak')\n@end")).toEqual([])
    expect(templateMessages('<code translate="no">Türkçe metin</code>')).toEqual([])
    expect(templateMessages('<div class="ax-menu" id="liste"></div>')).toEqual([])
  })

  it('bütün şablonlar çeviriyle derlenir ve satır sayısı değişmez', () => {
    const files = globSync(['addons/*/resources/views/**/*.edge', 'apps/server/resources/views/**/*.edge', 'packages/ui/views/**/*.edge'], { cwd: ROOT })
    expect(files.length).toBeGreaterThan(300)
    const broken: string[] = []
    const edge = Edge.create()
    for (const name of ['svg', 'vite', 'stack', 'pushTo', 'pushOnceTo']) if (!edge.tags[name]) edge.registerTag({ tagName: name, block: name.startsWith('push'), seekable: true, compile() {} })
    for (const file of files) {
      const source = readFileSync(join(ROOT, file), 'utf8')
      const marked = markTemplate(source)
      if (marked.split('\n').length !== source.split('\n').length) broken.push(`${file}: satır sayısı`)
      try {
        edge.asyncCompiler.compileRaw(marked, file)
      } catch (error) {
        broken.push(`${file}: ${(error as Error).message}`)
      }
    }
    expect(broken).toEqual([])
  }, 60_000)
})
