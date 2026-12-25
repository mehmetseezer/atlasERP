/** make:page şablonları: sayfa sorgusu, kaynakları okuyan bağdaştırıcı ve sayfanın tanımı. */
import { camel, pascal, q } from '../../src/naming.ts'
import type { ResolvedPage, SourceChoice } from '../../src/pages.ts'

export interface PageContext extends ResolvedPage {
  readonly module: { readonly id: string; readonly name: string }
}
const id = (c: PageContext) => c.input.id
export const pageQuery = (c: PageContext) => `Read${pascal(id(c))}Page`
export const pageHandler = (c: PageContext) => `${camel(id(c))}PageQueryHandler`
export const pagePermission = (c: PageContext) => `${c.module.id}.${id(c)}-page.read`

/** JSON değerini proje biçiminde TS ifadesine çevirir. */
function literal(value: unknown, indent = ''): string {
  if (typeof value === 'string') return q(value)
  if (typeof value !== 'object' || value === null) return String(value)
  const next = `${indent}  `
  const array = Array.isArray(value)
  const key = (k: string) => (/^[A-Za-z_]\w*$/.test(k) ? k : q(k))
  const items = (deep: string) => (array ? value.map((v) => literal(v, deep)) : Object.entries(value).map(([k, v]) => `${key(k)}: ${literal(v, deep)}`))
  if (!items(next).length) return array ? '[]' : '{}'
  const inline = items(indent).join(', ')
  if (!inline.includes('\n') && indent.length + inline.length < 110) return array ? `[${inline}]` : `{ ${inline} }`
  const body = items(next).map((x) => `${next}${x},\n`).join('')
  return array ? `[\n${body}${indent}]` : `{\n${body}${indent}}`
}

export const pageContract = (c: PageContext) => `/** ${c.page.title} sayfası (üreten: atlas make:page). */
import { defineQuery, type PageData } from '@atlas/sdk'

/** İzin: ${pagePermission(c)}. Kaynakların kendi izinleri ayrıca denetlenir; görülemeyen kaynak null döner. */
export const ${pageQuery(c)} = defineQuery<Record<string, never>, PageData>(${q(`${c.module.id}.read-${id(c)}-page.v1`)})
`

/** İki modülde aynı adlı liste sorgusu modül adıyla ayrılır. */
const local = (c: PageContext, s: SourceChoice) => (s.module === c.module.id ? s.const : `${pascal(s.module)}${s.const}`)

export function pageAdapter(c: PageContext): string {
  const modules = [...new Set(c.sources.map((s) => s.module))]
  const imports = modules
    .filter((m) => m !== c.module.id)
    .map((m) => `import { ${c.sources.filter((s) => s.module === m).map((s) => `${s.const} as ${local(c, s)}`).sort().join(', ')} } from ${q(`@atlas/addon-${m}/contracts`)}\n`)
  const own = c.sources.filter((s) => s.module === c.module.id).map((s) => s.const)
  return `/** ${c.page.title} sayfasının kaynakları kendi modüllerinin sorgularıyla okunur (üreten: atlas make:page). */
import { readPage, type PageData, type QueryBus, type QueryHandlerRegistration } from '@atlas/sdk'
${imports.join('')}import { ${[...own, pageQuery(c)].sort().join(', ')} } from '../../contracts/index.ts'

export const ${pageHandler(c)} = (${c.sources.length ? 'bus' : '_bus'}: () => QueryBus): QueryHandlerRegistration<Record<string, never>, PageData> => ({
  query: ${pageQuery(c)},
  access: { permission: ${q(pagePermission(c))} },
  handle: () =>
    readPage({
${c.sources.map((s) => `      ${/^\w+$/.test(s.id) ? s.id : q(s.id)}: () => bus().ask(${local(c, s)}, {}),\n`).join('')}    }),
})
`
}

export const pageScreen = (c: PageContext) => `/**
 * ${c.page.title} sayfası (üreten: atlas make:page). Yerleşim builder/pages/${id(c)}.json tanımından gelir ve Module
 * builder ekranında düzenlenir; blokları ui::page görünümü gerçek ekran parçalarıyla çizer.
 */
import { buildPage, respond, type HttpRequestContext, type HttpResponse, type PageDefinition } from '@atlas/sdk'
import { ${pageQuery(c)} } from '../../../contracts/index.ts'

export const PAGE: PageDefinition = ${literal(c.page)}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  return respond.view('ui::page/index', { ...buildPage(PAGE, await ctx.queries.ask(${pageQuery(c)}, {}), ctx.query) })
}
`

/** Öğelerin CSS ya da JS dosyası */
export const pageCodeFile = (c: PageContext, text: string) =>
  `/* ${c.page.title.replaceAll('*/', '')} sayfasının öğeleri (üreten: atlas make:page). Kaynağı builder/pages/${id(c)}.json; orada düzenlenir. */\n${text}`

export const pageTest = (c: PageContext) => `/** ${c.page.title} sayfası veri yokken ve görme izni yokken de kurulur (üreten: atlas make:page). */
import { buildPage } from '@atlas/sdk'
import { expect, it } from 'vitest'
import { PAGE } from '../../presentation/http/pages/${id(c)}.page.ts'

it('boş ve izinsiz veriyle bütün bloklar yerindedir', () => {
  const data = (rows: [] | null) => Object.fromEntries(Object.keys(PAGE.sources).map((name) => [name, rows]))
  for (const rows of [[], null] as const) expect(buildPage(PAGE, data(rows as [] | null)).nodes).toHaveLength(PAGE.blocks.length)
})
`
