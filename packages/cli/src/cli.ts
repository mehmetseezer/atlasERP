/**
 * atlas CLI, statik mod (Mimari Kitapçık 9.2): uygulama başlatılmaz, yalnızca dosya sistemi ve
 * manifestler okunur/yazılır. Çıkış kodları 9.6: 0 başarı, 1 genel hata, 2 doğrulama hatası.
 * Runtime komutları (modules:install, upgrade, outbox, ...) apps/server/bin/console.ts'tedir.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { readDefinition, readSeeds, readSettingsDefinition } from './definition.ts'
import { FieldSpecError } from './fields.ts'
import { parseApprovals, parseLookups, parsePanels, type AccessInput, type ListenInput } from './access.ts'
import { contractChoices, makeEntity, makeEntityFrom, updateEntityFrom } from './generators/entity.ts'
import { moduleNew } from './generators/module.ts'
import { makeEvent, makeMessage, makeMigration, makePermission } from './generators/parts.ts'
import { makePageFrom, updatePageFrom } from './generators/page.ts'
import { makeSettings, makeSettingsFrom, updateSettingsFrom } from './generators/settings.ts'
import type { CallInput } from './machine.ts'
import { readPageInput } from './pages.ts'
import { PlanError, type Plan } from './plan.ts'
import { readFeatures, type FeaturesInput } from './features.ts'
import type { ReportInput } from './reports.ts'
import { checkCatalogs, syncCatalogs } from './i18n/catalog.ts'
import { markSource } from './i18n/mark.ts'
import { discoverModules, validateModule, type ModuleReport } from './validate.ts'

export interface CliIo {
  readonly cwd: string
  out(line: string): void
  err(line: string): void
}

const HELP = `atlas — Atlas ERP geliştirici aracı (statik mod)

Kullanım:
  atlas module:new <id> [--name "Stok"] [--description "..."] [--order 300]
                    [--icon-shape leaves|fan|prism|ring|steps|chevrons|arches|knot]
                    [--icon-color blue|teal|orange|purple|green|pink|cyan|red|yellow|slate]
                    Modüle soyut bir icon.svg çizer; seçilmezse biçim ve renk koddan belirlenir.
                    [--icon "ti ti-box"] verilirse SVG yerine simge setindeki simge kullanılır.
  atlas make:entity <modül> <kayıt> --fields "<alanlar>" [--label "Depo"] [--plural-label "Depolar"]
                    [--plural <kebab-çoğul>] [--icon "ti ti-building-warehouse"]
                    [--states "draft=Taslak,active=Etkin" --transitions "activate=Etkinleştir:draft>active"]
                    Durum makinesi: süreç adımları, "Süreç" düğmeleri, geçiş komutları ve izinleri.
                    Etiketten sonra @Grup düğmeyi başka gruba alır: "approve=Onayla@Onay:draft>approved"
                    [--lines "<alanlar>" --line-amount "qty*unitPrice=Tutar" --line-totals "amount=Genel toplam,qty"]
                    Satırlı belge: satır tablosu, satır tutarı (miktar × fiyat) ve belge toplamları.
                    Geçişin sonundaki "!" en az bir satır ister: "post=İşle:draft>posted!". --lines-label bölüm adıdır.
                    [--seeds '[{"code":"KG","name":"Kilogram"}]']   "Hazır kayıtları ekle" düğmesi
                    [--lookups "partnerId.taxNumber=Vergi no"]   Bağlı kaydın bilgileri formda görünür
                    [--approval "confirm=amountTotal"]           Düğme önce onay kurallarına sorulur
                    [--calls '{"confirm":{"command":"finance.create-invoice.v1","input":{"partnerId":"$partnerId"}}}']
                    Düğme başka modülün komutunu aynı işlemde çalıştırır. Değerler: $alan, $id, $today, $line.alan
                    (hedef "lines[].qty" gibi listedeyse) ya da sabit metin. "result" oluşan kaydın yazılacağı alandır.
                    [--listens '[{"id":"paid","event":"finance.invoice-paid.v1","action":"update",
                                  "match":{"path":"invoiceId","field":"invoiceId"},"transition":"close"}]']
                    [--panel-slot]   Kaydın ekranını başka modüllerin panellerine açar
                    [--panels "contacts.partner-panel:partnerId=partnerId=Servis kayıtları"]
                    [--export]       Listede "Dışa aktar" düğmesi (CSV) ve izni
                    [--reports '[{"id":"summary","label":"Servis özeti","date":"openedOn",
                                  "groups":["partnerId","month"],"totals":["amountTotal"]}]']
                    Ölçütlü rapor: dönem, süzgeç, gruplama, grafik, toplam ve CSV. Verilmeyen liste
                    ("filters", "groups", "totals") kaydın uygun bütün alanlarından gelir.
                    "states" raporu yalnızca o durumlardaki kayıtlarla sınırlar.
                    [--features '{"board":{"by":"status"},"timeline":true}']   Görünüm ve otomasyon bölümleri:
                    publishes, notifies, reminders, timeline, ownership, board, calendar, measures, requiredBy,
                    customFields. Biçimleri README "Görünüm ve otomasyon" başlığındadır.
  atlas contracts:list <modül>
                    Modülün erişebildiği komutlar, dinleyebildiği olaylar ve panel yuvaları (girdileriyle).
  atlas make:entity <modül> --from <tanım.json>
                    Her üretim tanımı addons/<modül>/builder/<kayıt>.json dosyasına yazar; --from aynı biçimi okur.
  atlas make:entity <modül> --from <tanım.json> --update [--backfill '{"alan":"değer"}'] [--allow-conflicts]
                    Üretilmiş kaydı yeni tanıma taşır: alan, durum, düğme, seçenek ekler; yeni migration yazar.
                    Elle eklenen kod kalır. --backfill mevcut kayıtlara yazılacak değerdir;
                    satır alanı için anahtar "lines.<alan>" olur.
  atlas make:page <modül> --from <sayfa.json> [--update]
                    Sayfa tasarımı: bölüm, kutucuk, tablo, grafik, süzgeç; ekranda /_dev/builder üzerinden çizilir
  atlas make:settings <modül> --fields "<alanlar>" [--label "Depo ayarları"]
                    Şirket bazında tek kayıtlık ayarlar: tablo, sorgu, komut, ekran, izin ve menü.
  atlas make:settings <modül> --from <tanım.json> [--update]

  atlas make:command <modül> <ad> [--fields "<alanlar>"] [--permission <kaynak>.<eylem> | --public] [--label "..."]
  atlas make:query   <modül> <ad> [--fields "<alanlar>"] [--permission <kaynak>.<eylem> | --public] [--label "..."]
                    Sözleşme + işleyici + test. İş kuralı yerine derlenmeyen bir yer tutucu bırakılır.
  atlas make:event <modül> <ad> --fields "<alanlar>" [--realtime]
                    contracts/events/<ad>.v1.ts, şema testi ve manifestte yayın kaydı.
  atlas make:migration <modül> <ad> [--label "..."]
  atlas make:permission <modül> <kaynak>.<eylem> --label "..."

Alanlar: ad:tür[!][~varsayılan][=Etiket], virgülle ayrılır. "!" zorunlu demektir.
  Türler: text, code, textarea, int, decimal, money, date, bool,
          select(değer=Etiket|değer=Etiket), relation(<kayıt> | <modül>.<kayıt>),
          number(TL-{YYYY}-{SEQ:5}): belge numarası, kaydedince seriden verilir
          secret(tckn|iban|text): şifreli saklanır, maskeli görünür; açık hâli ayrı izin ister
  Varsayılan yeni kayıt formunu doldurur: active:bool~true=Etkin, openedOn:date~today=Tarih
  Kullanıcı bağlantısında (relation(base.user)) "~me" oturumdaki kullanıcıdır.
  Örnek:  --fields "code:code!=Kod,name:text!=Ad,capacity:decimal=Kapasite,active:bool=Etkin"
          --fields "kind:select(standard=Standart|cold=Soğuk hava)!=Tür,partnerId:relation(contacts.partner)=Cari"

  atlas module:validate [<modül>...] [--strict]
                    Mimari Kitapçık 5.7 kontrol listesi; modül verilmezse hepsi denetlenir.
                    Hata varsa 2 ile çıkar; --strict uyarıları da hata sayar.

Dil desteği (ADR-0064):
  atlas i18n:sync [--locale <kod>]
                    Çeviri dosyalarını koddaki metinlerle eşitler: yeni metni boş çeviriyle ekler, kullanılmayanı siler.
                    --locale yeni dil başlatır (ör. --locale de).
  atlas i18n:check [--strict]
                    Eksik, çelişkili ya da bozuk çevirileri ve çeviriye bağlanmamış metinleri listeler.
                    Hata varsa 2 ile çıkar; --strict uyarıları da hata sayar.
  atlas i18n:mark <dosya>...
                    Elle yazılmış .ts dosyasındaki metinleri çeviri çağrısına çevirir (şablonlarda gerekmez).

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

function readFrom(io: CliIo, from: string): string {
  const path = resolve(io.cwd, from)
  if (!existsSync(path)) throw new PlanError(`${from} bulunamadı.`)
  return readFileSync(path, 'utf8')
}

function parseJson<T>(flag: string, json: string | undefined): T | undefined {
  if (json === undefined) return undefined
  try {
    return JSON.parse(json) as T
  } catch {
    throw new PlanError(`--${flag} geçerli JSON olmalı (örnek: atlas help)`)
  }
}

function accessFlags(flags: Record<string, string | true>): AccessInput {
  const [lookups, panels] = [text(flags.lookups), text(flags.panels)]
  return defined({
    lookups: lookups === undefined ? undefined : parseLookups(lookups),
    listens: parseJson<ListenInput[]>('listens', text(flags.listens)),
    panelSlot: flags['panel-slot'] === true ? true : undefined,
    panels: panels === undefined ? undefined : parsePanels(panels),
  })
}

function parseBackfill(json: string | undefined): Record<string, string> | undefined {
  if (json === undefined) return undefined
  try {
    const [value] = readSeeds([JSON.parse(json)])
    return value
  } catch {
    throw new PlanError(`--backfill değerleri metin olan bir JSON nesnesi olmalı (örnek: {"kind":"standard"})`)
  }
}

function parseSeeds(json: string) {
  try {
    return readSeeds(JSON.parse(json))
  } catch (error) {
    if (error instanceof SyntaxError)
      throw new PlanError('--seeds geçerli JSON olmalı (örnek: [{"code":"KG","name":"Kilogram"}])')
    throw error
  }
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
      case 'module:validate':
        return validate(args, flags, io)
      case 'i18n:sync':
        return syncTexts(flags, io)
      case 'i18n:check':
        return checkTexts(flags, io)
      case 'i18n:mark':
        return markFiles(args, flags, io)
      case 'contracts:list': {
        if (!args[0]) throw new PlanError('kullanım: atlas contracts:list <modül>')
        if (!existsSync(resolve(io.cwd, text(flags.addons) ?? 'addons', args[0], 'module.json')))
          throw new PlanError(`${args[0]} modülü bulunamadı.`)
        const c = contractChoices({ root: io.cwd, module: args[0], ...defined({ addons: text(flags.addons) }) })
        if (json) io.out(JSON.stringify({ ok: true, ...c }))
        else
          for (const [title, list] of [['Komutlar', c.commands], ['Olaylar', c.events], ['Panel yuvaları', c.slots]] as const) {
            io.out(`${title}:`)
            for (const x of list) {
              io.out(`  ${x.name}${x.blocked ? ` (kullanılamaz: ${x.blocked})` : ''}`)
              const inputs = x.inputs.map((i) => `${i.path}${i.required ? '!' : ''}:${i.values?.join('|') ?? i.kind}`)
              if (inputs.length) io.out(`      ${inputs.join(', ')}`)
            }
          }
        return 0
      }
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
            iconShape: text(flags['icon-shape']),
            iconColor: text(flags['icon-color']),
            order: order && /^\d+$/.test(order) ? Number(order) : undefined,
            addons: text(flags.addons),
          }),
        })
        break
      }
      case 'make:entity': {
        const from = text(flags.from)
        if (args[0] && from) {
          if (args[1] || flags.fields) throw new PlanError('--from verilince kayıt adı ve alanlar dosyadan okunur')
          const target = {
            root: io.cwd,
            module: args[0],
            definition: readDefinition(readFrom(io, from)),
            ...defined({ addons: text(flags.addons) }),
          }
          const backfill = parseBackfill(text(flags.backfill))
          plan = flags.update ? updateEntityFrom({ ...target, ...defined({ backfill }) }) : makeEntityFrom(target)
          break
        }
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
            states: text(flags.states),
            transitions: text(flags.transitions),
            approvals: text(flags.approval) === undefined ? undefined : parseApprovals(text(flags.approval)!),
            calls: parseJson<Record<string, CallInput>>('calls', text(flags.calls)),
            access: accessFlags(flags),
            output: defined({
              export: flags.export === true ? true : undefined,
              reports: parseJson<ReportInput[]>('reports', text(flags.reports)),
            }),
            features: readFeatures(parseJson<FeaturesInput>('features', text(flags.features))),
            lines: text(flags.lines),
            linesLabel: text(flags['lines-label']),
            lineAmount: text(flags['line-amount']),
            lineTotals: text(flags['line-totals']),
            seeds: text(flags.seeds) === undefined ? undefined : parseSeeds(text(flags.seeds)!),
          }),
        })
        break
      }
      case 'make:page': {
        const from = text(flags.from)
        if (!args[0] || !from) throw new PlanError('kullanım: atlas make:page <modül> --from sayfa.json [--update]')
        const target = { root: io.cwd, module: args[0], page: readPageInput(readFrom(io, from)), ...defined({ addons: text(flags.addons) }) }
        plan = flags.update ? updatePageFrom(target) : makePageFrom(target)
        break
      }
      case 'make:settings': {
        if (!args[0]) throw new PlanError('kullanım: atlas make:settings <modül> --fields "..."')
        const from = text(flags.from)
        if (from) {
          if (flags.fields) throw new PlanError('--from verilince alanlar dosyadan okunur')
          const target = {
            root: io.cwd,
            module: args[0],
            definition: readSettingsDefinition(readFrom(io, from)),
            ...defined({ addons: text(flags.addons) }),
          }
          const backfill = parseBackfill(text(flags.backfill))
          plan = flags.update ? updateSettingsFrom({ ...target, ...defined({ backfill }) }) : makeSettingsFrom(target)
          break
        }
        const fields = text(flags.fields)
        if (!fields) throw new PlanError('--fields gerekli (örnek: --fields "approvalLimit:money=Onay eşiği")')
        plan = makeSettings({
          root: io.cwd,
          module: args[0],
          fields,
          ...defined({ label: text(flags.label), addons: text(flags.addons) }),
        })
        break
      }
      case 'make:command':
      case 'make:query': {
        if (!args[0] || !args[1]) throw new PlanError(`kullanım: atlas ${command} <modül> <ad>`)
        plan = makeMessage({
          root: io.cwd,
          module: args[0],
          name: args[1],
          kind: command === 'make:command' ? 'command' : 'query',
          ...defined({
            fields: text(flags.fields),
            permission: text(flags.permission),
            public: flags.public === true ? true : undefined,
            label: text(flags.label),
            addons: text(flags.addons),
          }),
        })
        break
      }
      case 'make:event': {
        if (!args[0] || !args[1]) throw new PlanError('kullanım: atlas make:event <modül> <ad> --fields "..."')
        const fields = text(flags.fields)
        if (!fields) throw new PlanError('--fields gerekli (olay yükünün alanları)')
        plan = makeEvent({
          root: io.cwd,
          module: args[0],
          name: args[1],
          fields,
          ...defined({ realtime: flags.realtime === true ? true : undefined, addons: text(flags.addons) }),
        })
        break
      }
      case 'make:migration': {
        if (!args[0] || !args[1]) throw new PlanError('kullanım: atlas make:migration <modül> <ad>')
        plan = makeMigration({
          root: io.cwd,
          module: args[0],
          name: args[1],
          ...defined({ label: text(flags.label), addons: text(flags.addons) }),
        })
        break
      }
      case 'make:permission': {
        if (!args[0] || !args[1])
          throw new PlanError('kullanım: atlas make:permission <modül> <kaynak>.<eylem> --label "..."')
        plan = makePermission({
          root: io.cwd,
          module: args[0],
          name: args[1],
          label: text(flags.label) ?? '',
          ...defined({ addons: text(flags.addons) }),
        })
        break
      }
      default:
        io.err(`Bilinmeyen komut: ${command}\n\n${HELP}`)
        return 2
    }
    const files = plan.apply({
      dryRun: flags['dry-run'] === true,
      allowConflicts: flags['allow-conflicts'] === true,
    })
    if (json) io.out(JSON.stringify({ ok: true, dryRun: flags['dry-run'] === true, files }))
    else {
      for (const f of files) io.out(`${{ create: '  + ', edit: '  ~ ', delete: '  - ' }[f.action]}${f.path}`)
      io.out(flags['dry-run'] === true ? '\nDeneme: hiçbir dosya yazılmadı.' : `\n${files.length} dosya yazıldı.`)
      if (command === 'module:new' && flags['dry-run'] !== true)
        io.out(
          `\nSıradaki adımlar:\n  atlas make:entity ${args[0]} <kayıt> --fields "..."\n  npm install\n  node apps/server/bin/console.ts modules:install ${args[0]} --enable`
        )
      if ((command === 'make:command' || command === 'make:query') && flags['dry-run'] !== true)
        io.out('\nİşleyicideki IS_KURALI_YAZILMADI satırı bilerek derlenmez: iş kuralını yazıp satırı silin.')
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

function validate(ids: string[], flags: Record<string, string | true>, io: CliIo): number {
  const json = flags.json === true
  const addons = text(flags.addons)
  const options = { root: io.cwd, ...defined({ addons }) }
  const targets = ids.length ? ids : discoverModules(options).map((m) => m.id)
  if (targets.length === 0) {
    io.err('Denetlenecek modül bulunamadı.')
    return 2
  }
  const reports: ModuleReport[] = []
  for (const id of targets) {
    try {
      reports.push(validateModule(id, options))
    } catch (error) {
      if (json) io.out(JSON.stringify({ ok: false, error: (error as Error).message }))
      else io.err(`Hata: ${(error as Error).message}`)
      return 2
    }
  }
  const strict = flags.strict === true
  const failed = reports.some((r) => r.errors > 0 || (strict && r.warnings > 0))
  if (json) {
    io.out(JSON.stringify({ ok: !failed, modules: reports.map(({ dir: _dir, ...r }) => r) }))
    return failed ? 2 : 0
  }
  for (const r of reports) {
    io.out(`${r.module}`)
    for (const c of r.checks) {
      const errors = c.findings.filter((f) => f.severity === 'error').length
      const mark = errors ? '✗' : c.findings.length ? '!' : '✓'
      io.out(`  ${mark} ${c.title}`)
      for (const f of c.findings)
        io.out(`      ${f.severity === 'error' ? 'hata' : 'uyarı'}: ${f.message}${f.file ? ` (${f.file})` : ''}`)
    }
  }
  const errors = reports.reduce((n, r) => n + r.errors, 0)
  const warnings = reports.reduce((n, r) => n + r.warnings, 0)
  io.out(`\n${reports.length} modül denetlendi: ${errors} hata, ${warnings} uyarı.`)
  return failed ? 2 : 0
}

function syncTexts(flags: Parsed['flags'], io: CliIo): number {
  const locale = text(flags.locale)
  if (locale && !/^[a-z]{2}$/.test(locale)) throw new PlanError('dil iki harfli kod olmalı: --locale de')
  const { written, missing } = syncCatalogs(io.cwd, { write: flags['dry-run'] !== true, ...(locale ? { locales: [locale] } : {}) })
  if (flags.json === true) io.out(JSON.stringify({ ok: true, files: written, missing }))
  else {
    for (const file of written) io.out(`  değişti  ${file}`)
    io.out(missing ? `${missing} metnin çevirisi yok; "atlas i18n:check" listeler.` : 'Bütün metinler çevrilmiş.')
  }
  return 0
}

function checkTexts(flags: Parsed['flags'], io: CliIo): number {
  const findings = checkCatalogs(io.cwd)
  const errors = findings.filter((f) => f.severity === 'error').length
  const failed = errors > 0 || (flags.strict === true && findings.length > 0)
  if (flags.json === true) io.out(JSON.stringify({ ok: !failed, findings }))
  else {
    for (const f of findings) io.out(`${f.severity === 'error' ? 'hata' : 'uyarı'}: ${f.file}: ${f.message}`)
    io.out(`Çeviriler denetlendi: ${errors} hata, ${findings.length - errors} uyarı.`)
  }
  return failed ? 2 : 0
}

function markFiles(files: readonly string[], flags: Parsed['flags'], io: CliIo): number {
  if (!files.length) throw new PlanError('kullanım: atlas i18n:mark <dosya>...')
  for (const file of files) {
    const path = resolve(io.cwd, file)
    if (!existsSync(path) || !/\.ts$/.test(path)) throw new PlanError(`${file} bir .ts dosyası değil.`)
    const source = readFileSync(path, 'utf8')
    const { text: marked, unresolved } = markSource(source, { path: relative(io.cwd, path).replace(/\\/g, '/') })
    if (marked !== source && flags['dry-run'] !== true) writeFileSync(path, marked)
    io.out(`${marked === source ? '  aynı    ' : '  değişti '} ${file}`)
    for (const u of unresolved) io.out(`      elle karar verin (satır ${u.line}): ${u.text}`)
  }
  return 0
}
