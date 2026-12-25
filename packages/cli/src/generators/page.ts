/** atlas make:page <modül> --from sayfa.json: tasarlanan sayfa (pages.ts), sorgusu, rotası, menüsü ve izni. */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as tpl from '../../templates/page/index.ts'
import { readDefinition } from '../definition.ts'
import { replaceBlock } from '../merge.ts'
import { camel, plural, q } from '../naming.ts'
import { pagePath, readPageInput, resolvePage, resolveSources, type PageInput, type ResolvedPage, type SourceChoice } from '../pages.ts'
import { Plan, PlanError } from '../plan.ts'
import { declare, insertBlock, relationChoices, WORKSPACE, type Block, type Declared, type Manifest } from './entity.ts'

interface Location {
  readonly root: string
  readonly module: string
  readonly addons?: string
}
interface Target extends Location {
  readonly page: PageInput
}
interface Page extends Declared {
  readonly files: ReadonlyMap<string, string>
  readonly blocks: readonly Block[]
}

const paths = (o: Location) => {
  const addonsDir = join(o.root, o.addons ?? 'addons')
  const dir = join(addonsDir, o.module)
  const manifestPath = join(dir, 'module.json')
  if (!existsSync(manifestPath)) throw new PlanError(`${o.addons ?? 'addons'}/${o.module}/module.json bulunamadı.`)
  return { addonsDir, dir, manifestPath, manifest: JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest }
}

/** Sayfanın okuyabileceği kayıt türleri: modülün kendisi ve bağımlı olabileceği modüller. */
export function pageSources(o: Location): SourceChoice[] {
  const targets = relationChoices(o).flatMap((r) => (r.blocked ? [] : [r.target]))
  return resolveSources({ addonsDir: paths(o).addonsDir, module: o.module, targets })
}

/** Tanımı denetler ve çalışma biçimine çevirir (tuval ve üretim). `sources`: önceden okunmuş kaynaklar. */
export const resolvePageInput = (o: Target & { readonly sources?: readonly SourceChoice[] }): ResolvedPage =>
  resolvePage(o.page, paths(o).manifest, o.sources ?? pageSources(o))

function describe(o: Target): Page {
  const at = paths(o)
  const { manifest, dir } = at
  const c: tpl.PageContext = { ...resolvePageInput(o), module: { id: manifest.id, name: manifest.name } }
  const id = c.input.id
  const builder = join(dir, 'builder')
  const records = existsSync(builder) ? readdirSync(builder).filter((f) => f.endsWith('.json') && !f.startsWith('_')) : []
  // /pages adresi kayıt türünündür; sayfa adresi onun kayıt ekranıyla karışır.
  if (records.some((f) => { const d = readDefinition(readFileSync(join(builder, f), 'utf8')); return (d.plural ?? plural(d.name)) === 'pages' }))
    throw new PlanError('modülde adresi /pages olan kayıt türü var; bu modüle sayfa eklenemez')
  const name = camel(id)
  const route = `pages.${id}`
  const permission = tpl.pagePermission(c)
  const files = new Map([
    [pagePath(id), `${JSON.stringify(c.input, null, 2)}\n`],
    [`contracts/${id}-page.ts`, tpl.pageContract(c)],
    [`infrastructure/adapters/${id}-page.ts`, tpl.pageAdapter(c)],
    [`presentation/http/pages/${id}.page.ts`, tpl.pageScreen(c)],
    [`tests/unit/${id}-page.test.ts`, tpl.pageTest(c)],
    ...(c.css ? [[`resources/pages/${id}.css`, tpl.pageCodeFile(c, c.css)] as const] : []),
    ...(c.js ? [[`resources/pages/${id}.js`, tpl.pageCodeFile(c, c.js)] as const] : []),
  ])
  const label = c.page.title
  return {
    ...at,
    files,
    permissions: [{ name: permission, label: `${label} sayfasını görüntüle` }],
    foreign: [...new Set(c.sources.map((s) => s.module))].filter((m) => m !== manifest.id),
    heard: [],
    subscribes: [],
    buses: { query: true, command: false },
    blocks: [
      { path: 'index.ts', marker: 'imports', lines: [`import { ${tpl.pageHandler(c)} } from './infrastructure/adapters/${id}-page.ts'`] },
      { path: 'index.ts', marker: 'queries', lines: [`${tpl.pageHandler(c)}(bus),`] },
      { path: 'contracts/index.ts', marker: 'exports', lines: [`export * from './${id}-page.ts'`] },
      { path: 'registration/permissions.ts', marker: 'permissions', lines: [`permissions.define(${q(permission)}, { label: ${q(`${label} sayfasını görüntüle`)} })`] },
      {
        path: 'registration/navigation.ts',
        marker: 'navigation',
        lines: ['{', `  id: ${q(`${manifest.id}.page-${id}`)},`, `  label: ${q(label)},`, `  icon: ${q(c.icon)},`, `  route: ${q(route)},`, `  permission: ${q(permission)},`, '},'],
      },
      { path: 'presentation/http/routes.ts', marker: 'imports', lines: [`import * as ${name}Page from './pages/${id}.page.ts'`] },
      { path: 'presentation/http/routes.ts', marker: 'routes', lines: [`['GET', '/pages/${id}', ${q(route)}, p(${q(permission)}), ${name}Page.show],`] },
      { path: WORKSPACE, marker: 'tiles', lines: [`if (await ctx.can(${q(permission)})) links.push({ label: ${q(label)}, href: ctx.url(${q(route)}) })`] },
    ],
  }
}

export function makePageFrom(o: Target): Plan {
  const p = describe(o)
  const plan = new Plan(o.root)
  for (const [path, content] of p.files) plan.create(join(p.dir, path), content)
  declare(plan, p, [])
  for (const b of p.blocks) plan.edit(join(p.dir, b.path), insertBlock(b))
  return plan
}

/** Yerleşimi değiştirir; sayfa dosyasına elle eklenen kod birleştirilir (merge.ts). */
export function updatePageFrom(o: Target): Plan {
  const path = join(paths(o).dir, pagePath(o.page.id))
  if (!existsSync(path)) throw new PlanError(`"${o.page.id}": sayfa tanımı yok; yalnızca builder ile üretilmiş sayfa değiştirilir.`)
  const before = describe({ ...o, page: readPageInput(readFileSync(path, 'utf8')) })
  const after = describe(o)
  const plan = new Plan(o.root)
  for (const [file, content] of after.files) {
    if (file === pagePath(o.page.id)) plan.edit(join(after.dir, file), () => content)
    else if (before.files.has(file)) plan.merge(join(after.dir, file), before.files.get(file)!, content)
    // Öğelere ilk kez CSS ya da JS yazıldı.
    else plan.create(join(after.dir, file), content)
  }
  for (const [file, content] of before.files) if (!after.files.has(file)) plan.remove(join(after.dir, file), content)
  declare(plan, after, [])
  after.blocks.forEach((b, i) => {
    const previous = before.blocks[i]!.lines
    if (previous.join('\n') !== b.lines.join('\n')) plan.edit(join(after.dir, b.path), (text) => replaceBlock(text, previous, b.lines, insertBlock(b)))
  })
  return plan
}
