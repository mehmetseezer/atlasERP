/**
 * atlas CLI, statik mod (Mimari Kitapçık 9.2): uygulama başlatılmaz, yalnızca dosya sistemi ve
 * manifestler okunur/yazılır. Çıkış kodları 9.6: 0 başarı, 1 genel hata, 2 doğrulama hatası.
 * Runtime komutları (modules:install, upgrade, outbox, ...) apps/server/bin/console.ts'tedir.
 */
import { FieldSpecError } from './fields.ts'
import { makeEntity } from './generators/entity.ts'
import { moduleNew } from './generators/module.ts'
import { PlanError, type Plan } from './plan.ts'

export interface CliIo {
  readonly cwd: string
  out(line: string): void
  err(line: string): void
}

const HELP = `atlas — Atlas ERP geliştirici aracı (statik mod)

Kullanım:
  atlas module:new <id> [--name "Stok"] [--description "..."] [--icon "ti ti-box"] [--order 300]
  atlas make:entity <modül> <kayıt> --fields "<alanlar>" [--label "Depo"] [--plural-label "Depolar"]
                    [--plural <kebab-çoğul>] [--icon "ti ti-building-warehouse"]

Alanlar: ad:tür[!][=Etiket], virgülle ayrılır. "!" zorunlu demektir.
  Türler: text, code, textarea, int, decimal, money, date, bool
  Örnek:  --fields "code:code!=Kod,name:text!=Ad,capacity:decimal=Kapasite,active:bool=Etkin"

Ortak bayraklar:
  --dry-run   Dosyaları yazmadan ne üretileceğini gösterir
  --json      Sonucu JSON olarak yazar

Üretilen modülü kurmak için:
  npm install
  node apps/server/bin/console.ts modules:install <id> --enable`

interface Parsed {
  readonly command: string
  readonly args: string[]
  readonly flags: Record<string, string | true>
}

export function parseArgs(argv: readonly string[]): Parsed {
  const args: string[] = []
  const flags: Record<string, string | true> = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!
    if (a.startsWith('--')) {
      const [key, inline] = a.slice(2).split(/=(.*)/s, 2) as [string, string | undefined]
      if (inline !== undefined) flags[key] = inline
      else if (argv[i + 1] !== undefined && !argv[i + 1]!.startsWith('--')) flags[key] = argv[++i]!
      else flags[key] = true
    } else args.push(a)
  }
  return { command: args.shift() ?? 'help', args, flags }
}

const text = (v: string | true | undefined) => (typeof v === 'string' && v.trim() ? v : undefined)
/** Verilmeyen bayrakları atar (exactOptionalPropertyTypes). */
const defined = <T extends object>(o: T) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>
  }

export function run(argv: readonly string[], io: CliIo): number {
  const { command, args, flags } = parseArgs(argv)
  const json = flags.json === true
  let plan: Plan
  try {
    switch (command) {
      case 'help':
      case '--help':
      case '-h':
        io.out(HELP)
        return 0
      case 'module:new': {
        if (!args[0]) throw new PlanError('modül kimliği gerekli: atlas module:new <id>')
        const order = text(flags.order)
        plan = moduleNew({
          root: io.cwd,
          id: args[0],
          ...defined({
            name: text(flags.name),
            description: text(flags.description),
            icon: text(flags.icon),
            order: order && /^\d+$/.test(order) ? Number(order) : undefined,
            addons: text(flags.addons),
          }),
        })
        break
      }
      case 'make:entity': {
        if (!args[0] || !args[1]) throw new PlanError('kullanım: atlas make:entity <modül> <kayıt> --fields "..."')
        const fields = text(flags.fields)
        if (!fields) throw new PlanError('--fields gerekli (örnek: --fields "code:code!=Kod,name:text!=Ad")')
        plan = makeEntity({
          root: io.cwd,
          module: args[0],
          name: args[1],
          fields,
          ...defined({
            label: text(flags.label),
            pluralLabel: text(flags['plural-label']),
            plural: text(flags.plural),
            icon: text(flags.icon),
            addons: text(flags.addons),
          }),
        })
        break
      }
      default:
        io.err(`Bilinmeyen komut: ${command}\n\n${HELP}`)
        return 2
    }
    const files = plan.apply({ dryRun: flags['dry-run'] === true })
    if (json) io.out(JSON.stringify({ ok: true, dryRun: flags['dry-run'] === true, files }))
    else {
      for (const f of files) io.out(`${f.action === 'create' ? '  + ' : '  ~ '}${f.path}`)
      io.out(flags['dry-run'] === true ? '\nDeneme: hiçbir dosya yazılmadı.' : `\n${files.length} dosya yazıldı.`)
      if (command === 'module:new' && flags['dry-run'] !== true)
        io.out(
          `\nSıradaki adımlar:\n  atlas make:entity ${args[0]} <kayıt> --fields "..."\n  npm install\n  node apps/server/bin/console.ts modules:install ${args[0]} --enable`
        )
      if (command === 'make:entity' && flags['dry-run'] !== true)
        io.out(`\nKurulu bir modülde: node apps/server/bin/console.ts modules:upgrade ${args[0]}`)
    }
    return 0
  } catch (error) {
    if (error instanceof PlanError || error instanceof FieldSpecError) {
      if (json) io.out(JSON.stringify({ ok: false, error: error.message }))
      else io.err(`Hata: ${error.message}`)
      return 2
    }
    throw error
  }
}
