/**
 * Renders the kitchen sink to static HTML without booting an AdonisJS app.
 *
 *   node kitchen-sink/render.mjs          → kitchen-sink/.out/{index,shell}.html
 *
 * The output is then served/built by Vite (kitchen-sink/vite.config.js), which
 * compiles css/app.css (Tailwind v4) and js/index.js exactly like the host app would.
 * Host-only Edge globals (request, flashMessages, csrfField, @vite …) are stubbed here.
 */
import { Edge, edgeGlobals } from 'edge.js'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { kitchenSinkFixtures } from './fixtures.js'
import { mountUi } from '../server/index.js'

const outDir = fileURLToPath(new URL('./.out/', import.meta.url))
const registry = JSON.parse(await readFile(new URL('../registry.json', import.meta.url), 'utf8'))

const edge = mountUi(Edge.create())

// @vite([...]) is provided by @adonisjs/vite in the host app. Here the assets are injected
// via `assetTags`, so the tag emits the same tags the kitchen sink layout uses.
edge.registerTag({
  tagName: 'vite',
  block: false,
  seekable: true,
  compile(_parser, buffer) {
    buffer.outputExpression('state.assetTags', 'vite', 0, false)
  },
})

const assetTags =
  '<link rel="stylesheet" href="../../css/app.css" />\n' +
  '<script type="module" src="../../js/index.js"></script>'

const demoMenus = [
  {
    id: 'sales',
    name: 'Satış',
    icon: 'ti ti-shopping-cart',
    route: '/sales',
    sequence: 10,
    children: [
      {
        id: 'sales.orders',
        name: 'Siparişler',
        icon: 'ti ti-file-invoice',
        route: '/_ui/kitchen-sink',
        sequence: 1,
      },
      {
        id: 'sales.quotes',
        name: 'Teklifler',
        icon: 'ti ti-file-text',
        route: '/sales/quotes',
        sequence: 2,
      },
      {
        id: 'sales.customers',
        name: 'Müşteriler',
        icon: 'ti ti-users',
        route: '/sales/customers',
        sequence: 3,
      },
    ],
  },
  {
    id: 'stock',
    name: 'Stok',
    icon: 'ti ti-building-warehouse',
    route: '/stock',
    sequence: 20,
    children: [
      {
        id: 'stock.moves',
        name: 'Hareketler',
        icon: 'ti ti-arrows-exchange',
        route: '/stock/moves',
        sequence: 1,
      },
    ],
  },
]

const flashBag = { inputErrorsBag: { ks_with_error: ['Bu alan zorunludur (örnek flash hatası).'] } }
const hostStubs = {
  assetTags,
  csrfToken: 'kitchen-sink',
  csrfField: () =>
    edgeGlobals.html.safe('<input type="hidden" name="_csrf" value="kitchen-sink" />'),
  old: () => '',
  flashMessages: {
    get: (key, fallback) => (key in flashBag ? flashBag[key] : fallback),
    has: (key) => key in flashBag && key !== 'inputErrorsBag',
    all: () => flashBag,
  },
  request: { url: () => '/_ui/kitchen-sink', qs: () => ({}) },
  urlFor: (route) => `#${route}`,
  formAttributes: (route) => ({ method: 'POST', action: `#${route}` }),
  // App-shell context (normally shared by the host's navigation/addon manager)
  auth: { user: { id: 1, fullName: 'Demo Kullanıcı', email: 'demo@atlas.local' } },
  activeCompany: { id: 1, name: 'Atlas Demo A.Ş.' },
  sidebarMenus: demoMenus,
  activeAddons: [],
  addonAssets: { styles: [], scripts: [] },
  addonGlobalWidgets: [],
  resolvePageTitle: () => 'Atlas UI · Kabuk önizlemesi',
  resolveActiveModule: () => demoMenus[0],
  flattenMenusForSearch: () => [],
  resolveQuickCreateRoute: () => null,
  resolveModuleColor: () => '#0f6cbd',
}

const byCategory = {}
for (const [key, entry] of Object.entries(registry.components)) {
  ;(byCategory[entry.category] ||= []).push(key)
}

const pages = {
  'index.html': ['ui::kitchen_sink/index', { shellHref: './shell.html' }],
  'shell.html': ['ui::kitchen_sink/shell', {}],
}

await mkdir(outDir, { recursive: true })
for (const [file, [template, extra]] of Object.entries(pages)) {
  // Components only see globals + shared state (not render-local state), so share everything,
  // the same way the host app shares request/flash/auth through its view renderer.
  const html = await edge
    .createRenderer()
    .share({
      ...hostStubs,
      ...extra,
      registry,
      fixtures: kitchenSinkFixtures(),
      entryCount: Object.keys(registry.components).length,
      categoryOrder: Object.keys(registry.categories),
      byCategory,
    })
    .render(template)
  await writeFile(`${outDir}${file}`, html)
}

// Coverage check: every registry entry must be rendered by the kitchen sink.
const index = await readFile(`${outDir}index.html`, 'utf8')
const rendered = new Set([...index.matchAll(/data-registry-key="([^"]+)"/g)].map((m) => m[1]))
const missing = Object.keys(registry.components).filter((key) => !rendered.has(key))
if (missing.length) {
  console.error(`Kitchen sink is missing ${missing.length} registry entries: ${missing.join(', ')}`)
  process.exit(1)
}
console.log(
  `Kitchen sink rendered: ${rendered.size}/${Object.keys(registry.components).length} registry entries → ${outDir}`
)
