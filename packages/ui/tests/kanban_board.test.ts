import { fileURLToPath } from 'node:url'
import { Edge } from 'edge.js'
import { describe, expect, it } from 'vitest'

const edge = Edge.create()
edge.mount('ui', fileURLToPath(new URL('../views', import.meta.url)))

const items = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `k${i}`, title: `Kart ${i}`, amount: 10 }))
const render = (n: number) =>
  edge.renderRaw("@!component('ui::components/kanban_board', { columns, moveUrlTemplate })", { columns: [{ id: 'closed', title: 'Kapandı', items: items(n) }], moveUrlTemplate: '/x/:id' })

describe('kanban panosu', () => {
  it('kalabalık sütunda ilk 100 kartı çizer, sayaç bütün kayıtları gösterir', async () => {
    const html = await render(130)
    expect(html.match(/data-item-id=/g)).toHaveLength(100)
    expect(html).toMatch(/data-col-count[^>]*>\s*130\s*</)
    expect(html).toContain('data-hidden-count="30"')
    expect(html).toContain('data-hidden-amount="300"')
    expect(html).toContain('30 kayıt daha listede')
  })
  it('az kartta sınır görünmez', async () => {
    const html = await render(3)
    expect(html.match(/data-item-id=/g)).toHaveLength(3)
    expect(html).not.toContain('kayıt daha listede')
  })
})
