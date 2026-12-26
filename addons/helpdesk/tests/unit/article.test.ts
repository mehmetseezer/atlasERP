/** Makaleler girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readArticleInput } from '../../application/article.ts'
import { ArticleMachine } from '../../contracts/index.ts'

const VALID = { title: 'Örnek başlık', categoryId: 'kayit-1', body: 'Örnek metin', isPublic: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readArticleInput(r)
  return { value, issues: r.issues }
}

describe('helpdesk · Makale girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['title', 'body']))
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = ArticleMachine.states.map((s) => s.id) as string[]
    expect(ArticleMachine.initial).toBe(ids[0])
    for (const t of ArticleMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
