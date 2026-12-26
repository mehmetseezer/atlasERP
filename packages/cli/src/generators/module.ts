/** atlas module:new <id>: Bölüm 4 iskeleti, templates/module şablonlarından. */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as tpl from '../../templates/module/index.ts'
import { defaultIcon, ICON_COLORS, ICON_SHAPES, isIconColor, isIconShape, moduleIcon } from '../../templates/module/icon.ts'
import { ICON, labelProblem } from '../naming.ts'
import { Plan, PlanError } from '../plan.ts'
import { TOURS_FILE, toursJson } from './tours.ts'

export interface ModuleOptions {
  readonly root: string
  readonly id: string
  readonly name?: string
  readonly description?: string
  /** Verilirse icon.svg üretilmez, menüde bu simge sınıfı kullanılır (örn. 'ti ti-box'). */
  readonly icon?: string
  /** icon.svg biçimi ve rengi (templates/module/icon.ts); verilmezse kimlikten belirlenir. */
  readonly iconShape?: string
  readonly iconColor?: string
  readonly order?: number
  /** addons klasörü (kökten göreli, varsayılan addons) */
  readonly addons?: string
}

export function moduleNew(o: ModuleOptions): Plan {
  if (!/^[a-z][a-z0-9]*$/.test(o.id))
    throw new PlanError(
      `"${o.id}": modül kimliği küçük harf ve rakamdan oluşmalı (örnek: stock); manifest tire kabul etmez`
    )
  if (o.id.length > 30) throw new PlanError('modül kimliği en çok 30 karakter olabilir')
  const dir = join(o.root, o.addons ?? 'addons', o.id)
  if (existsSync(dir)) throw new PlanError(`${o.addons ?? 'addons'}/${o.id} zaten var.`)
  const c: tpl.ModuleContext = {
    id: o.id,
    name: o.name?.trim() || o.id,
    description: o.description?.trim() || `${o.name?.trim() || o.id} modülü.`,
    icon: o.icon || `svg:${o.id}`,
    order: o.order ?? 500,
  }
  for (const [at, text] of [['modül adı', c.name], ['açıklama', c.description]] as const) {
    const problem = labelProblem(text)
    if (problem) throw new PlanError(`${at} uygun değil (${problem})`)
  }
  if (o.icon && !ICON.test(o.icon)) throw new PlanError(`"${o.icon}": simge biçimi uygun değil (örnek: ti ti-box)`)
  const auto = defaultIcon(o.id)
  const shape = o.iconShape || auto.shape
  const color = o.iconColor || auto.color
  if (!isIconShape(shape)) throw new PlanError(`"${shape}": ikon biçimi şunlardan biri olmalı: ${Object.keys(ICON_SHAPES).join(', ')}`)
  if (!isIconColor(color)) throw new PlanError(`"${color}": ikon rengi şunlardan biri olmalı: ${Object.keys(ICON_COLORS).join(', ')}`)
  const plan = new Plan(o.root)
  const file = (path: string, content: string) => plan.create(join(dir, path), content)
  file('module.json', tpl.manifest(c))
  file('package.json', tpl.packageJson(c))
  if (!o.icon) file('icon.svg', moduleIcon(shape, color))
  file('index.ts', tpl.entry(c))
  file('contracts/index.ts', tpl.contractsIndex(c))
  file('application/tables.ts', tpl.applicationTables(c))
  file('infrastructure/tables.ts', tpl.infrastructureTables(c))
  file('infrastructure/migrations/.gitkeep', '')
  file('registration/permissions.ts', tpl.permissions(c))
  file('registration/navigation.ts', tpl.navigation(c))
  file('presentation/http/routes.ts', tpl.routes(c))
  file('presentation/http/form-errors.ts', tpl.formErrors)
  file('presentation/http/controllers/workspace.controller.ts', tpl.workspaceController(c))
  file('resources/views/workspace.edge', tpl.workspaceView(c))
  file('resources/views/partials/_messages.edge', tpl.messagesPartial)
  // Açıklama yazıldıysa modülü ilk açana tanıtım olarak gösterilir.
  if (o.description?.trim()) file(TOURS_FILE, toursJson({ module: c.description, pages: {} }))
  file('tests/unit/.gitkeep', '')
  // Sunucu uygulaması modül paketini bağımlılık olarak bilir (npm install bağlar).
  const server = join(o.root, 'apps/server/package.json')
  if (existsSync(server) && JSON.parse(readFileSync(server, 'utf8')).dependencies)
    plan.edit(server, (text) => {
      const pkg = JSON.parse(text) as { dependencies: Record<string, string> }
      pkg.dependencies[`@atlas/addon-${o.id}`] = '*'
      pkg.dependencies = Object.fromEntries(Object.entries(pkg.dependencies).sort(([a], [b]) => a.localeCompare(b)))
      return `${JSON.stringify(pkg, null, 2)}\n`
    })
  return plan
}
