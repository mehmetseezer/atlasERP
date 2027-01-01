/**
 * Demo veritabanını doldurur (ADR-0069). Bütün kayıtlar gerçek komutlarla açılır: tablo yazılmaz, iş kuralı atlanmaz.
 * Modül sözleşmesi değişince senaryo derlenmez ya da testi düşer; demo uygulamadan geri kalamaz.
 */
import { createApplication, type CreateApplicationOptions } from '../start/kernel.ts'
import type { Demo } from './demo.ts'
import { setupCatalog } from './setup/catalog.ts'
import { setupCompany } from './setup/company.ts'
import { setupPartners } from './setup/partners.ts'
import { SCENARIOS } from './scenarios/index.ts'
import { Timeline } from './timeline.ts'
import { World } from './world.ts'

/** Kurulum sırası: bağımlılıklar önce. "example" geliştirici örneğidir, demoya girmez. */
export const DEMO_MODULES = [
  'base', 'contacts', 'product', 'stock', 'finance', 'sales', 'purchase', 'crm', 'hr', 'assets', 'payroll', 'accounting',
  'edocument', 'manufacturing', 'maintenance', 'quality', 'project', 'helpdesk', 'fleet', 'logistics', 'pos',
] as const

export interface SeedOptions {
  readonly env: Record<string, string | undefined>
  readonly now?: Date
  readonly log?: (line: string) => void
  /** Yalnızca bu senaryolar (geliştirirken) */
  readonly only?: readonly string[]
}

export interface SeedResult {
  readonly failures: ReadonlyArray<{ readonly name: string; readonly error: unknown }>
  /** Yarım kalan arka plan işlerinin açıklaması */
  readonly unfinished: readonly string[]
}

export async function seedDemo(options: SeedOptions): Promise<SeedResult> {
  const log = options.log ?? (() => {})
  // Kurulum ve kurulan modüllerle çalışma ayrı açılışlardır (ADR-0005)
  const base: Omit<CreateApplicationOptions, 'clock'> = { profile: 'console', env: options.env }
  const time = new Timeline(options.now ?? new Date(), -125)
  const installer = createApplication({ ...base, clock: time.clock })
  await installer.kernel.boot()
  try {
    for (const id of DEMO_MODULES) {
      await installer.modules().install(id)
      await installer.modules().enable(id)
    }
  } finally {
    await installer.kernel.shutdown()
  }
  log(`${DEMO_MODULES.length} modül kuruldu`)

  const app = createApplication({ ...base, clock: time.clock })
  await app.kernel.boot()
  try {
    const w = new World(app, time)
    const company = await setupCompany(w)
    const demo: Demo = { w, company, partners: await setupPartners(w, company), catalog: await setupCatalog(w, company) }
    log('şirket, kullanıcılar, cariler ve ürünler hazır')
    const chosen = SCENARIOS.filter((s) => !options.only || options.only.includes(s.name))
    const failures = await time.run(chosen.map((s) => ({ name: s.name, play: () => s.play(demo) })))
    await w.work()
    log(`${chosen.length - failures.length} senaryo işlendi`)
    return { failures, unfinished: await w.unfinished() }
  } finally {
    await app.kernel.shutdown()
  }
}
