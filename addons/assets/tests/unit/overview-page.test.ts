/** Sabit kıymet panosu sayfası veri yokken ve görme izni yokken de kurulur (üreten: atlas make:page). */
import { buildPage } from '@atlas/sdk'
import { expect, it } from 'vitest'
import { PAGE } from '../../presentation/http/pages/overview.page.ts'

it('boş ve izinsiz veriyle bütün bloklar yerindedir', () => {
  const data = (rows: [] | null) => Object.fromEntries(Object.keys(PAGE.sources).map((name) => [name, rows]))
  for (const rows of [[], null] as const) expect(buildPage(PAGE, data(rows as [] | null)).nodes).toHaveLength(PAGE.blocks.length)
})
