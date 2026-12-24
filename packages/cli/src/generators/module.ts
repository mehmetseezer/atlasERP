/** atlas module:new <id>: Bölüm 4 iskeleti, templates/module şablonlarından. */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as tpl from '../../templates/module/index.ts'
import { ICON, labelProblem } from '../naming.ts'
import { Plan, PlanError } from '../plan.ts'

export interface ModuleOptions {
  readonly root: string
  readonly id: string
  readonly name?: string
  readonly description?: string
  readonly icon?: string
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
    icon: o.icon || 'ti ti-apps',
    order: o.order ?? 500,
  }
  for (const [at, text] of [['modül adı', c.name], ['açıklama', c.description]] as const) {
    const problem = labelProblem(text)
    if (problem) throw new PlanError(`${at} uygun değil (${problem})`)
  }
  if (!ICON.test(c.icon)) throw new PlanError(`"${c.icon}": simge biçimi uygun değil (örnek: ti ti-box)`)
  const plan = new Plan(o.root)
  const file = (path: string, content: string) => plan.create(join(dir, path), content)
  file('module.json', tpl.manifest(c))
  file('package.json', tpl.packageJson(c))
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
