/**
 * atlas make:entity <modül> <kayıt> --fields ...: bir kayıt türünü uçtan uca üretir ve modülün
 * kayıt dosyalarına (`// atlas:` işaretçileri) bağlar.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import * as tpl from '../../templates/entity/index.ts'
import * as lineTpl from '../../templates/entity/lines.ts'
import * as accessTpl from '../../templates/entity/access.ts'
import * as reportTpl from '../../templates/entity/reports.ts'
import * as featureTpl from '../../templates/entity/features.ts'
import { checkedRelations, guardedFields, hasSignals, secretFields, tableOptions } from '../../templates/entity/context.ts'
import { eventContract, eventTest, type EventContext } from '../../templates/parts/index.ts'
import { accessInput, checkAccessChange, moduleContracts, NO_ACCESS, resolveAccess, type AccessInput, type ContractChoices } from '../access.ts'
import {
  checkDefinition,
  definitionText,
  DEFINITION_VERSION,
  fieldInput,
  linesInput,
  readDefinition,
  type EntityDefinition,
  type Seed,
} from '../definition.ts'
import { NO_RULES, resolveRules, rulesInput } from '../rules.ts'
import { designInput, NO_DESIGN, resolveDesign, type DesignInput } from '../design.ts'
import { addedFields, alterColumns, checkMachineChange, sealedLater, type Backfill } from '../evolve.ts'
import { checkFeaturesChange, featuresInput, NO_FEATURES, resolveFeatures, resolveMeasures, type FeaturesInput, type OwnEntity, type Publish, WRITE_MESSAGE } from '../features.ts'
import { buildFields, fieldAction, FieldSpecError, parseFields, type Field } from '../fields.ts'
import { checkLinesChange, parseLines, type Lines } from '../lines.ts'
import { parseMachine, type ApprovalInput, type CallInput } from '../machine.ts'
import { replaceBlock } from '../merge.ts'
import { camel, KEBAB, lowerFirst, pascal, plural as pluralOf, q, snake, upperFirst } from '../naming.ts'
import { insertAt, Plan, PlanError } from '../plan.ts'
import { listRelationTargets, resolveRelation, type Relation, type RelationChoice } from '../relations.ts'
import { checkOutputChange, NO_OUTPUT, outputInput, resolveOutput, type OutputInput } from '../reports.ts'

export interface EntityOptions {
  readonly root: string
  readonly module: string
  readonly name: string
  readonly fields: string
  readonly label?: string
  readonly pluralLabel?: string
  readonly plural?: string
  readonly icon?: string
  readonly addons?: string
  /** Durum makinesi: "draft=Taslak,active=Etkin" */
  readonly states?: string
  /** "activate=Etkinleştir:draft>active" */
  readonly transitions?: string
  /** Hazır kayıtlar: [{ code: 'KG', name: 'Kilogram' }] */
  readonly seeds?: readonly Seed[]
  /** Satırlı belge: satır alanları, "qty*unitPrice=Tutar" ve "amount=Genel toplam,qty" */
  readonly lines?: string
  readonly linesLabel?: string
  readonly lineAmount?: string
  readonly lineTotals?: string
  /** Onaya giden düğmeler: { confirm: { amount: 'amountTotal' } } */
  readonly approvals?: Readonly<Record<string, ApprovalInput>>
  /** Başka modülün komutunu çalıştıran düğmeler */
  readonly calls?: Readonly<Record<string, CallInput>>
  /** Bağlı bilgiler, olay dinleyicileri ve paneller */
  readonly access?: AccessInput
  /** CSV dışa aktarma ve raporlar */
  readonly output?: OutputInput
  /** Olay, bildirim, pano, takvim, kendi kayıtları gibi yetenekler */
  readonly features?: FeaturesInput
  /** Başlık alanı, liste sütunları, birlikte benzersiz alanlar, kopyalama */
  readonly design?: DesignInput
}

export interface Manifest {
  id: string
  name: string
  data: { tablePrefix: string; tables: Array<{ name: string; scope: string }> }
  permissions: string[]
  capabilities?: string[]
  events?: { publishes?: Array<{ name: string; realtime?: boolean }>; subscribes?: string[] }
  version?: string
  dependencies?: { required?: Record<string, string>; optional?: Record<string, string> }
}

/** Komut satırı bayraklarından üretir. */
export function makeEntity(o: EntityOptions): Plan {
  if (!!o.states !== !!o.transitions) throw new FieldSpecError('--states ve --transitions birlikte verilmeli')
  const machine = o.states && o.transitions ? parseMachine(o.states, o.transitions) : undefined
  if (!o.lines && (o.lineAmount || o.lineTotals || o.linesLabel))
    throw new FieldSpecError('satır tutarı ve toplam için satır alanları gerekli (--lines)')
  const lines = o.lines
    ? parseLines(
        {
          fields: o.lines,
          ...(o.linesLabel ? { label: o.linesLabel } : {}),
          ...(o.lineAmount ? { amount: o.lineAmount } : {}),
          ...(o.lineTotals ? { totals: o.lineTotals } : {}),
        },
        fieldInput
      )
    : undefined
  const step = [...Object.keys(o.approvals ?? {}), ...Object.keys(o.calls ?? {})].find(
    (id) => !machine?.transitions.some((t) => t.id === id)
  )
  if (step) throw new FieldSpecError(`"${step}": onay ya da komut verilen düğme yok (--transitions)`)
  const text = (key: 'label' | 'pluralLabel' | 'plural' | 'icon') => (o[key]?.trim() ? { [key]: o[key].trim() } : {})
  const definition: EntityDefinition = {
      version: DEFINITION_VERSION,
      name: o.name,
      ...text('plural'),
      ...text('label'),
      ...text('pluralLabel'),
      ...text('icon'),
      fields: parseFields(o.fields, { record: true }).map(fieldInput),
      ...(machine
        ? {
            states: machine.states,
            transitions: machine.transitions.map((t) => ({
              ...t,
              ...(o.approvals?.[t.id] ? { approval: o.approvals[t.id]! } : {}),
              ...(o.calls?.[t.id] ? { call: o.calls[t.id]! } : {}),
            })),
          }
        : {}),
      ...(o.seeds?.length ? { seeds: o.seeds } : {}),
      ...(lines ? { lines } : {}),
      ...accessInput(o.access ?? {}),
      ...o.output,
      ...featuresInput(o.features ?? {}),
      ...designInput(o.design ?? {}),
    }
  // Çağrı ve dinleyiciler JSON olarak gelir; tanım dosyasıyla aynı biçim denetiminden geçer.
  return makeEntityFrom({
    root: o.root,
    module: o.module,
    ...(o.addons ? { addons: o.addons } : {}),
    definition: readDefinition(JSON.stringify(definition)),
  })
}

interface Target {
  readonly root: string
  readonly module: string
  readonly addons?: string
  readonly definition: EntityDefinition
}

/** `// atlas:` işaretçisine bağlanan üretilmiş blok; güncellemede eskisi yenisiyle değişir. */
export interface Block {
  readonly path: string
  readonly marker: string
  readonly lines: readonly string[]
  /** İşaretçi yerine rotalardan önce eklenir (index.ts) */
  readonly beforeRoutes?: boolean
}

/** Manifest, paket ve yolların bildirimi için gerekenler (kayıt ve sayfa) */
export type Declared = Pick<Entity, 'dir' | 'addonsDir' | 'manifest' | 'manifestPath' | 'permissions' | 'foreign' | 'heard' | 'subscribes' | 'buses' | 'publishes' | 'capabilities'>

interface Entity {
  readonly dir: string
  readonly addonsDir: string
  readonly manifest: Manifest
  readonly manifestPath: string
  readonly lay: ReturnType<typeof moduleLayout>
  readonly c: tpl.EntityContext
  readonly permissions: ReadonlyArray<{ readonly name: string; readonly label: string }>
  /** Sorgusu, komutu ya da panel yuvası kullanılan modüller: zorunlu bağımlılık */
  readonly foreign: readonly string[]
  /** Yalnızca olayı dinlenen modüller: isteğe bağlı bağımlılık da olabilir */
  readonly heard: readonly string[]
  readonly subscribes: readonly string[]
  /** Yayımlanan olaylar ve gereken modül kabiliyetleri */
  readonly publishes?: readonly string[]
  readonly capabilities?: readonly string[]
  readonly buses: { readonly query: boolean; readonly command: boolean }
  /** Yalnızca bu kayda ait dosyalar (modüle göreli) */
  readonly files: ReadonlyMap<string, string>
  readonly blocks: readonly Block[]
}

/** Tanımı denetler ve üretilecek her şeyi hesaplar; diske dokunmaz. */
function describe(o: Target): Entity {
  const d = o.definition
  const addonsDir = join(o.root, o.addons ?? 'addons')
  const dir = join(addonsDir, o.module)
  const manifestPath = join(dir, 'module.json')
  if (!existsSync(manifestPath)) throw new PlanError(`${o.addons ?? 'addons'}/${o.module}/module.json bulunamadı.`)
  if (!KEBAB.test(d.name)) throw new PlanError(`"${d.name}": kayıt adı küçük harf ve tire olmalı (örnek: stock-level)`)
  const plural = d.plural ?? pluralOf(d.name)
  if (!KEBAB.test(plural)) throw new PlanError(`"${plural}": çoğul ad küçük harf ve tire olmalı`)
  if (plural === d.name) throw new PlanError('çoğul ad tekil addan farklı olmalı (--plural)')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest
  const { fields, machine, seeds, lines } = checkDefinition(d)
  const design = resolveDesign(d, { fields, machine })
  const table = `${manifest.data.tablePrefix}${snake(plural)}`
  const lay = moduleLayout(dir, `${o.addons ?? 'addons'}/${o.module}`)
  const relationsOf = (list: readonly Field[]) => {
    // Seçim listesi türleri (<Kayıt><Alan>) sözleşmedeki öbür adlarla çakışmasın.
    const taken = list.find((f) => f.type === 'select' && ['dto', 'input', 'row', 'refs', 'machine'].includes(f.name))
    if (taken) throw new FieldSpecError(`"${taken.name}": seçim listesi alanı için bu ad ayrılmış`)
    const out: Record<string, Relation> = {}
    for (const f of list)
      if (f.target)
        out[f.name] = resolveRelation({
          target: f.target,
          moduleId: manifest.id,
          addonsDir,
          tableTypes: lay.tableTypes,
          self: { name: d.name, listQuery: `List${pascal(plural)}`, tableProp: camel(plural), table, fields, title: design.title },
        })
    return out
  }
  const relations = relationsOf(fields)
  const label = d.label?.trim() || upperFirst(d.name.replace(/-/g, ' '))
  const lineEntity = (l: Lines): tpl.EntityContext => ({
    module: { id: manifest.id, name: manifest.name },
    name: `${d.name}-line`,
    pascal: pascal(`${d.name}-line`),
    camel: camel(`${d.name}-line`),
    plural: `${d.name}-lines`,
    pluralPascal: pascal(`${d.name}-lines`),
    pluralCamel: camel(`${d.name}-lines`),
    label: `${label} satırı`,
    pluralLabel: `${label} satırları`,
    table: `${manifest.data.tablePrefix}${snake(`${d.name}-lines`)}`,
    icon: 'ti ti-list',
    fields: l.fields,
    relations: relationsOf(l.fields),
    access: NO_ACCESS,
    output: NO_OUTPUT,
    features: NO_FEATURES,
    design: NO_DESIGN,
    rules: NO_RULES,
  })
  const pluralLabel = d.pluralLabel?.trim() || label
  const menu = d.menu?.trim()
  const inMenu = menu ? [`  menu: ${q(menu)},`] : []
  const access = resolveAccess(d, {
    moduleId: manifest.id,
    addonsDir,
    name: d.name,
    label,
    pluralLabel,
    fields,
    relations,
    ...(machine ? { machine } : {}),
    ...(lines ? { lines } : {}),
  })
  /** Aynı modülde builder ile üretilmiş başka bir kayıt: alanları ve tablosu */
  const entityOf = (name: string): OwnEntity | undefined => {
    const path = join(dir, definitionPath(name))
    if (!KEBAB.test(name) || !existsSync(path)) return undefined
    const found = resolveRelation({ target: { entity: name }, moduleId: manifest.id, addonsDir, tableTypes: lay.tableTypes, self: { name: d.name, listQuery: '', tableProp: '', table: '', fields } })
    return { tableProp: found.tableProp!, fields: buildFields(readDefinition(readFileSync(path, 'utf8')).fields, { record: true }) }
  }
  const own = { moduleId: manifest.id, name: d.name, pluralLabel, fields, relations, machine, lines, entityOf, tableProp: camel(plural) }
  const measures = resolveMeasures(d, own)
  const features = resolveFeatures(d, own, measures)
  const c: tpl.EntityContext = {
    module: { id: manifest.id, name: manifest.name },
    name: d.name,
    pascal: pascal(d.name),
    camel: camel(d.name),
    plural,
    pluralPascal: pascal(plural),
    pluralCamel: camel(plural),
    label,
    pluralLabel,
    table,
    icon: d.icon || 'ti ti-list',
    fields,
    relations,
    ...(machine ? { machine } : {}),
    ...(seeds ? { seeds } : {}),
    ...(lines ? { lines: { ...lines, entity: lineEntity(lines) } } : {}),
    access,
    output: resolveOutput(d, { label, fields, machine, lines, measures }),
    features,
    design,
    rules: resolveRules(d, { fields, machine, ownership: d.ownership, unique: d.unique }),
  }
  const L = c.lines?.entity
  const linked = [...Object.values(relations), ...Object.values(L?.relations ?? {})]
  const perm = (action: string) => `${c.module.id}.${c.name}.${action}`
  const permissions = [
    { name: perm('read'), label: `${c.pluralLabel} kayıtlarını görüntüle` },
    { name: perm('create'), label: `Yeni ${lowerFirst(c.label)} kaydı aç` },
    { name: perm('update'), label: `${c.label} kaydını düzenle` },
    { name: perm('delete'), label: `${c.label} kaydını sil` },
    ...(machine?.transitions ?? []).map((t) => ({ name: perm(t.id), label: `${c.label}: ${t.label}` })),
    ...(c.output.export ? [{ name: perm('export'), label: `${c.pluralLabel} kayıtlarını dışa aktar (CSV)` }] : []),
    ...(c.output.reports.length ? [{ name: perm('report'), label: `${c.pluralLabel} raporlarını görüntüle` }] : []),
    ...[...Map.groupBy(guardedFields(c), (f) => f.permission!)].map(([id, list]) => ({ name: perm(fieldAction(id)), label: `${c.label}: ${list.map((f) => f.label).join(', ')} bilgisini gör ve değiştir` })),
    ...(secretFields(c).length ? [{ name: perm('reveal'), label: `${c.label}: gizli alanları açık gör` }] : []),
    ...(features.messages ? [{ name: perm(WRITE_MESSAGE), label: `${c.label}: kayıttan e-posta yaz` }] : []),
    ...(features.owner ? [{ name: perm('read-all'), label: `${c.pluralLabel}: başkalarının kayıtlarını da gör` }] : []),
  ]
  const other = (modules: readonly string[]) => [...new Set(modules)].filter((m) => m !== manifest.id)
  const foreign = other([
    ...linked.flatMap((x) => x.module ?? []),
    ...access.calls.map((x) => x.module),
    ...access.panels.map((x) => x.module),
    ...(access.approvals.length ? ['base'] : []),
  ])
  const number = hasNumber(c)

  const files = new Map([
    // Tanım, çözülmüş adlarla yazılır: varsayılanlar sonradan değişse de aynı kayıt yeniden üretilebilir.
    [
      definitionPath(c.name),
      definitionText({
        version: DEFINITION_VERSION,
        name: c.name,
        plural: c.plural,
        label: c.label,
        pluralLabel: c.pluralLabel,
        icon: c.icon,
        ...(menu ? { menu } : {}),
        fields: fields.map(fieldInput),
        ...(machine ? { states: machine.states, transitions: machine.transitions } : {}),
        ...(seeds ? { seeds } : {}),
        ...(lines ? { lines: linesInput(lines) } : {}),
        ...accessInput(d),
        ...outputInput(c.output),
        ...featuresInput(d),
        ...designInput(d),
        ...rulesInput(d),
      }),
    ],
    [`contracts/${c.name}.ts`, tpl.contracts(c)],
    [`application/${c.name}.ts`, tpl.application(c)],
    [`presentation/http/controllers/${c.name}.controller.ts`, tpl.controller(c)],
    [`resources/views/${c.plural}/index.edge`, tpl.listView(c)],
    [`resources/views/${c.plural}/form.edge`, tpl.formView(c)],
    [`resources/views/${c.plural}/delete.edge`, tpl.deleteView(c)],
    [`tests/unit/${c.name}.test.ts`, tpl.unitTest(c)],
  ])
  if (features.bulk.length) files.set(`resources/views/${c.plural}/bulk.edge`, tpl.bulkView(c))
  if (L) {
    files.set(`contracts/${L.name}.ts`, lineTpl.lineContracts(c))
    files.set(`domain/${c.name}.ts`, lineTpl.domain(c))
    files.set(`application/${L.name}.ts`, lineTpl.lineApplication(c))
    files.set(`presentation/http/controllers/${L.name}.ts`, lineTpl.lineController(c))
    files.set(`resources/views/${c.plural}/_lines.edge`, lineTpl.linesView(c))
    files.set(`resources/views/${c.plural}/_line.edge`, lineTpl.lineView(c))
    files.set(`tests/unit/${L.name}.test.ts`, lineTpl.lineTest(c))
  }
  /** Bağlantısı olan tablolar: başlık, satır */
  const withRefs = [c, ...(L ? [L] : [])].filter((x) => checkedRelations(x).length)
  for (const x of withRefs)
    files.set(
      `infrastructure/adapters/${x.name}-refs.ts`,
      tpl.refsAdapter(x, { type: lay.tablesType, file: basename(lay.tableTypes) })
    )
  const parts = {
    links: accessTpl.hasLinks(c),
    actions: accessTpl.hasActions(c),
    events: accessTpl.hasEvents(c),
    eventCommands: accessTpl.hasEventCommands(c),
    panels: accessTpl.hasPanels(c),
  }
  const adapter = (part: string) => `infrastructure/adapters/${c.name}-${part}.ts`
  if (parts.links) {
    files.set(`application/${c.name}-links.ts`, accessTpl.linksApplication(c))
    files.set(adapter('links'), accessTpl.linksAdapter(c))
  }
  if (parts.actions) files.set(adapter('actions'), accessTpl.actionsAdapter(c))
  if (parts.eventCommands) files.set(`application/${c.name}-events.ts`, accessTpl.eventsApplication(c))
  if (parts.events) {
    files.set(adapter('events'), accessTpl.eventsAdapter(c))
    files.set(`tests/unit/${c.name}-events.test.ts`, accessTpl.eventsTest(c))
  }
  if (parts.panels) {
    files.set(`application/${c.name}-panels.ts`, accessTpl.panelsApplication(c))
    files.set(adapter('panels'), accessTpl.panelsAdapter(c))
    files.set(`resources/views/${c.plural}/_panel.edge`, accessTpl.panelView(c))
  }
  if (features.team) files.set(adapter('teams'), featureTpl.teamsAdapter(c, { type: lay.tablesType, file: basename(lay.tableTypes) }))
  const reports = c.output.reports
  if (c.output.export) {
    files.set(`contracts/${c.name}-reports.ts`, reportTpl.reportContracts(c))
    files.set(`application/${c.name}-reports.ts`, reportTpl.reportApplication(c))
    files.set(`presentation/http/controllers/${c.name}-reports.controller.ts`, reportTpl.reportController(c))
  }
  if (reports.length) {
    files.set(`resources/views/${c.plural}/report.edge`, reportTpl.reportView(c))
    files.set(`tests/unit/${c.name}-reports.test.ts`, reportTpl.reportTest(c))
  }
  const { publishes, board, calendar } = features
  const signals = hasSignals(c)
  const reminders = featureTpl.hasReminders(c)
  const extras = featureTpl.hasExtras(c)
  for (const p of publishes) {
    const event = eventOf(c, p)
    files.set(featureTpl.eventFile(p.id), eventContract(event))
    files.set(`tests/unit/${p.id}.event.test.ts`, eventTest(event))
  }
  if (signals) files.set(`application/${c.name}-signals.ts`, featureTpl.signalsApplication(c))
  if (reminders) files.set(`application/${c.name}-reminders.ts`, featureTpl.remindersApplication(c))
  if (extras) files.set(`application/${c.name}-extras.ts`, featureTpl.extrasApplication(c))
  if (board) {
    files.set(`presentation/http/controllers/${c.name}-board.controller.ts`, featureTpl.boardController(c))
    files.set(`resources/views/${c.plural}/board.edge`, featureTpl.boardView(c))
  }
  if (calendar) {
    files.set(`presentation/http/controllers/${c.name}-calendar.controller.ts`, featureTpl.calendarController(c))
    files.set(`resources/views/${c.plural}/calendar.edge`, featureTpl.calendarView(c))
  }
  const commandBus = commandBusName(readFileSync(join(dir, 'index.ts'), 'utf8'))
  const actions = parts.actions ? [`${c.camel}Actions(${commandBus})`] : []
  const teams = features.team ? [`${c.camel}Teams(${lay.tables})`] : []
  const tables = [`${lay.tables}.${c.pluralCamel}`, ...(L ? [`${lay.tables}.${L.pluralCamel}`] : [])]

  const r = (method: string, path: string, name: string, action: string, handler: string) =>
    `['${method}', '/${c.plural}${path}', '${c.plural}.${name}', p(${q(perm(action))}), ${c.camel}.${handler}],`
  const rr = (path: string, name: string, action: string, handler: string) =>
    `['GET', '/${c.plural}${path}', '${c.plural}.${name}', p(${q(perm(action))}), ${c.camel}Reports.${handler}],`
  const blocks: Block[] = [
    {
      path: 'index.ts',
      marker: 'imports',
      lines: [
        `import { ${number ? `${tpl.sequenceName(c)}, ` : ''}${c.camel}CommandHandlers, ${c.camel}QueryHandlers } from './application/${c.name}.ts'`,
        ...withRefs.map((x) => `import { ${x.camel}Refs } from './infrastructure/adapters/${x.name}-refs.ts'`),
        ...(features.team ? [`import { ${c.camel}Teams } from './${adapter('teams')}'`] : []),
        ...(parts.links
          ? [
              `import { ${c.camel}LinkQueryHandlers } from './application/${c.name}-links.ts'`,
              `import { ${c.camel}Links } from './${adapter('links')}'`,
            ]
          : []),
        ...(parts.actions ? [`import { ${c.camel}Actions } from './${adapter('actions')}'`] : []),
        ...(parts.eventCommands ? [`import { ${c.camel}EventCommandHandlers } from './application/${c.name}-events.ts'`] : []),
        ...(parts.events ? [`import { register${c.pascal}Events } from './${adapter('events')}'`] : []),
        ...(parts.panels
          ? [
              `import { ${c.camel}PanelQueryHandlers } from './application/${c.name}-panels.ts'`,
              `import { register${c.pascal}Panels } from './${adapter('panels')}'`,
            ]
          : []),
        ...(c.output.export ? [`import { ${c.camel}ReportQueryHandlers } from './application/${c.name}-reports.ts'`] : []),
        ...(access.panelSlot ? [`import { ${accessTpl.panelSlotName(c)} } from './contracts/${c.name}.ts'`] : []),
        ...publishes.map((p) => `import { ${p.const}, parse${p.const} } from './${featureTpl.eventFile(p.id)}'`),
        ...(reminders ? [`import { ${c.camel}ReminderCommandHandlers, ${c.camel}Reminders } from './application/${c.name}-reminders.ts'`] : []),
        ...(extras ? [`import { ${c.camel}ExtraQueryHandlers } from './application/${c.name}-extras.ts'`] : []),
      ],
    },
    {
      path: 'index.ts',
      marker: 'commands',
      lines: [
        `...${c.camel}CommandHandlers(${[...tables, ...withRefs.map((x) => tpl.refsCall(x, lay.tables)), ...actions, ...teams].join(', ')}),`,
        ...(parts.eventCommands
          ? [`...${c.camel}EventCommandHandlers(${accessTpl.hasSteppedEvents(c) ? [...tables, ...actions].join(', ') : tables[0]}),`]
          : []),
        ...(reminders ? [`...${c.camel}ReminderCommandHandlers(${tables[0]}),`] : []),
      ],
    },
    {
      path: 'index.ts',
      marker: 'queries',
      lines: [
        `...${c.camel}QueryHandlers(${[...tables, ...teams].join(', ')}),`,
        ...(parts.links
          ? [`...${c.camel}LinkQueryHandlers(${[...(accessTpl.hasLookups(c) ? [tables[0]] : []), `${c.camel}Links(bus)`, ...(accessTpl.hasLookups(c) ? teams : [])].join(', ')}),`]
          : []),
        ...(parts.panels ? [`...${c.camel}PanelQueryHandlers(${[...(c.lines?.totals.length ? tables : [tables[0]]), ...teams].join(', ')}),`] : []),
        ...(c.output.export ? [`...${c.camel}ReportQueryHandlers(${[...(c.lines?.totals.length ? tables : [tables[0]]), ...teams].join(', ')}),`] : []),
        ...(extras ? [`...${c.camel}ExtraQueryHandlers(${[tables[0], ...teams].join(', ')}),`] : []),
      ],
    },
    {
      path: 'index.ts',
      marker: 'registrations',
      beforeRoutes: true,
      lines: [
        ...(access.panelSlot ? [`ctx.extensions.declare(${accessTpl.panelSlotName(c)})`] : []),
        ...(parts.panels ? [`register${c.pascal}Panels(ctx.extensions)`] : []),
        ...(parts.events ? [`register${c.pascal}Events(ctx.events.subscribe)`] : []),
        ...publishes.map((p) => `ctx.events.publish.register({ event: ${p.const}, validate: parse${p.const} })`),
        ...(features.customFields ? [`ctx.customFields.target({ type: ${q(`${c.module.id}.${c.name}`)}, label: ${q(c.label)} })`] : []),
        ...(reminders ? featureTpl.reminderRegistration(c) : []),
      ],
    },
    {
      path: 'contracts/index.ts',
      marker: 'exports',
      lines: [
        ...(c.output.export ? [`export * from './${c.name}-reports.ts'`] : []),
        ...publishes.map((p) => `export * from './events/${p.id}.v1.ts'`),
      ],
    },
    {
      path: 'registration/permissions.ts',
      marker: 'permissions',
      lines: permissions.map((p) => `permissions.define(${q(p.name)}, { label: ${q(p.label)} })`),
    },
    {
      path: 'registration/navigation.ts',
      marker: 'navigation',
      lines: [
        `{`,
        `  id: ${q(`${c.module.id}.${c.plural}`)},`,
        `  label: ${q(c.pluralLabel)},`,
        `  icon: ${q(c.icon)},`,
        `  route: ${q(`${c.plural}.index`)},`,
        `  permission: ${q(perm('read'))},`,
        ...inMenu,
        `},`,
        ...reports.flatMap((x) => [
          `{`,
          `  id: ${q(`${c.module.id}.${c.plural}-${reportTpl.reportRoute(x)}`)},`,
          `  label: ${q(x.label)},`,
          `  icon: 'ti ti-chart-bar',`,
          `  route: ${q(`${c.plural}.${reportTpl.reportRoute(x)}`)},`,
          `  permission: ${q(perm('report'))},`,
          ...inMenu,
          `},`,
        ]),
        ...[...(board ? [{ id: 'board', label: board.label, icon: 'ti ti-layout-kanban' }] : []), ...(calendar ? [{ id: 'calendar', label: calendar.label, icon: 'ti ti-calendar' }] : [])].flatMap((x) => [
          `{`,
          `  id: ${q(`${c.module.id}.${c.plural}-${x.id}`)},`,
          `  label: ${q(x.label)},`,
          `  icon: ${q(x.icon)},`,
          `  route: ${q(`${c.plural}.${x.id}`)},`,
          `  permission: ${q(perm('read'))},`,
          ...inMenu,
          `},`,
        ]),
      ],
    },
    {
      path: 'presentation/http/routes.ts',
      marker: 'imports',
      lines: [
        `import { Get${c.pascal}${features.timeline ? `, ${featureTpl.timelineQuery(c)}` : ''} } from '../../contracts/${c.name}.ts'`,
        `import * as ${c.camel} from './controllers/${c.name}.controller.ts'`,
        ...(c.output.export ? [`import * as ${c.camel}Reports from './controllers/${c.name}-reports.controller.ts'`] : []),
        ...(board ? [`import * as ${c.camel}Board from './controllers/${c.name}-board.controller.ts'`] : []),
        ...(calendar ? [`import * as ${c.camel}Calendar from './controllers/${c.name}-calendar.controller.ts'`] : []),
      ],
    },
    {
      path: 'presentation/http/routes.ts',
      marker: 'lists',
      lines: [`'${c.plural}.index': ${tpl.listDefinition(c)},`],
    },
    {
      path: 'presentation/http/routes.ts',
      marker: 'records',
      lines: [
        `'${c.plural}.show': { type: ${q(`${c.module.id}.${c.name}`)}, read: Get${c.pascal}, edit: ${q(perm('update'))}${features.timeline ? `, timeline: ${featureTpl.timelineQuery(c)}` : ''}${features.messages ? `, messages: { permission: ${q(perm(WRITE_MESSAGE))}${features.messages.email ? `, email: ${q(features.messages.email.name)}` : ''} }` : ''} },`,
      ],
    },
    {
      path: 'presentation/http/routes.ts',
      marker: 'routes',
      lines: [
        r('GET', '', 'index', 'read', 'index'),
        r('GET', '/new', 'new', 'create', 'create'),
        ...(c.output.export ? [rr('/export', 'export', 'export', 'exportAll')] : []),
        ...reports.flatMap((x) => [
          rr(`/reports/${x.id}`, reportTpl.reportRoute(x), 'report', `report(${q(x.id)})`),
          rr(`/reports/${x.id}/export`, `${reportTpl.reportRoute(x)}-export`, 'export', `exportReport(${q(x.id)})`),
        ]),
        ...(board ? [`['GET', '/${c.plural}/board', '${c.plural}.board', p(${q(perm('read'))}), ${c.camel}Board.board],`] : []),
        ...(calendar ? [`['GET', '/${c.plural}/calendar', '${c.plural}.calendar', p(${q(perm('read'))}), ${c.camel}Calendar.calendar],`] : []),
        // `/:id/<düğme>` adreslerinden önce gelir.
        ...features.bulk.map((id) => r('POST', `/bulk/${id}`, `bulk-${id}`, id, `bulk(${q(id)})`)),
        r('POST', '', 'store', 'create', 'store'),
        ...(seeds ? [r('POST', '/defaults', 'defaults', 'create', 'loadDefaults')] : []),
        r('GET', '/:id', 'show', 'read', 'show'),
        r('POST', '/:id', 'update', 'update', 'update'),
        r('GET', '/:id/delete', 'delete', 'delete', 'confirmDelete'),
        r('POST', '/:id/delete', 'destroy', 'delete', 'destroy'),
        ...(secretFields(c).length ? [r('POST', '/:id/reveal', 'reveal', 'reveal', 'reveal')] : []),
        ...(machine?.transitions.map((t) => r('POST', `/:id/${t.id}`, t.id, t.id, `act(${q(t.id)})`)) ?? []),
        ...(board ? [`['POST', '/${c.plural}/:id/move', '${c.plural}.move', p(${q(perm(board.link ? 'update' : 'read'))}), ${c.camel}Board.move],`] : []),
      ],
    },
    {
      path: WORKSPACE,
      marker: 'tiles',
      lines: [
        `if (await ctx.can(${q(perm('read'))})) {`,
        `  const href = ctx.url(${q(`${c.plural}.index`)})`,
        `  const count = (await ctx.queries.ask(List${c.pluralPascal}, {})).length`,
        `  tiles.push({ title: ${q(c.pluralLabel)}, value: String(count), icon: ${q(c.icon)}, href })`,
        `  links.push({ label: ${q(c.pluralLabel)}, href })`,
        `}`,
      ],
    },
  ]
  return {
    dir,
    addonsDir,
    manifest,
    manifestPath,
    lay,
    c,
    permissions,
    foreign,
    heard: other(access.listeners.map((l) => l.module)).filter((m) => !foreign.includes(m)),
    subscribes: [...new Set([...access.listeners.map((l) => l.event), ...(access.approvals.length ? accessTpl.APPROVAL_EVENT_NAMES : [])])],
    buses: { query: linked.some((x) => x.module) || parts.links, command: parts.actions },
    publishes: publishes.map((p) => p.event),
    capabilities: [...(reminders ? ['jobs'] : []), ...(access.panelSlot || parts.panels ? ['extensions'] : [])],
    files,
    blocks,
  }
}

/** Olay sözleşmesi make:event ile aynı şablondan gelir. */
const eventOf = (c: tpl.EntityContext, p: Publish): EventContext => ({ module: c.module, name: p.id, pascal: p.const, event: p.event, fields: p.payload })

export const WORKSPACE = 'presentation/http/controllers/workspace.controller.ts'
const hasNumber = (c: tpl.EntityContext) => c.fields.some((f) => f.type === 'number')
export const definitionPath = (entity: string) => `builder/${entity}.json`

/** Başka modüle erişim: package.json, module.json, sorgu ve komut yolu. İzinler, tablo ve olaylar da manifestte bildirilir. */
export function declare(plan: Plan, e: Declared, newTables: readonly string[]): void {
  const at = (path: string) => join(e.dir, path)
  const { required = {}, optional = {} } = e.manifest.dependencies ?? {}
  const missing = [...e.foreign.filter((id) => !required[id]), ...e.heard.filter((id) => !required[id] && !optional[id])]
  for (const id of missing) assertDependable(e.addonsDir, e.manifest, id)
  const packages = [...e.foreign, ...e.heard].map((id) => `@atlas/addon-${id}`)
  if (packages.length)
    plan.edit(at('package.json'), (text) => {
      const p = JSON.parse(text) as { dependencies?: Record<string, string> }
      const added = packages.filter((name) => !p.dependencies?.[name])
      if (!added.length) return text
      const deps = { ...p.dependencies, ...Object.fromEntries(added.map((name) => [name, '*'])) }
      p.dependencies = Object.fromEntries(Object.entries(deps).sort(([a], [b]) => a.localeCompare(b)))
      return `${JSON.stringify(p, null, 2)}\n`
    })
  const added = e.permissions.map((p) => p.name).filter((p) => !e.manifest.permissions.includes(p))
  const subscribes = e.subscribes.filter((name) => !e.manifest.events?.subscribes?.includes(name))
  const publishes = (e.publishes ?? []).filter((name) => !e.manifest.events?.publishes?.some((x) => x.name === name))
  const capabilities = (e.capabilities ?? []).filter((name) => !e.manifest.capabilities?.includes(name))
  if (newTables.length || added.length || missing.length || subscribes.length || publishes.length || capabilities.length)
    plan.edit(e.manifestPath, (text) => {
      const m = JSON.parse(text) as Manifest
      m.data.tables.push(...newTables.map((name) => ({ name, scope: 'company' })))
      m.permissions.push(...added)
      if (missing.length) {
        m.dependencies ??= {}
        m.dependencies.required = {
          ...m.dependencies.required,
          ...Object.fromEntries(missing.map((id) => [id, versionRange(e.addonsDir, id)])),
        }
      }
      if (subscribes.length) {
        m.events = { ...m.events, subscribes: [...(m.events?.subscribes ?? []), ...subscribes] }
        if (!m.capabilities?.includes('events')) m.capabilities = [...(m.capabilities ?? []), 'events']
      }
      if (publishes.length) {
        m.events = { ...m.events, publishes: [...(m.events?.publishes ?? []), ...publishes.map((name) => ({ name, realtime: false }))], subscribes: m.events?.subscribes ?? [] }
        if (!m.capabilities?.includes('events')) m.capabilities = [...(m.capabilities ?? []), 'events']
      }
      if (capabilities.length) m.capabilities = [...(m.capabilities ?? []), ...capabilities]
      return `${JSON.stringify(m, null, 2)}\n`
    })
  if (e.buses.query) plan.edit(at('index.ts'), (text) => ensureBus(text, e.manifest.id))
  if (e.buses.command) plan.edit(at('index.ts'), (text) => ensureCommandBus(text, e.manifest.id))
}

function assertNewTable(e: Entity, table: string): void {
  if (e.manifest.data.tables.some((t) => t.name === table)) throw new PlanError(`${table} tablosu modülde zaten var.`)
}

/** Tablonun sözleşmesini ve tipini modüle bağlar. */
function bindTable(plan: Plan, e: Entity, x: tpl.EntityContext): void {
  plan.edit(join(e.dir, 'contracts/index.ts'), insertAt('exports', `export * from './${x.name}.ts'`))
  addTable(plan, e.dir, e.lay, { prop: x.pluralCamel, row: `${x.pascal}Row`, file: x.name, table: x.table, options: tableOptions(x) })
}

const ROUTES = /^([ \t]*)registerRoutes\(ctx\.http\)/m
export const insertBlock = (b: Block) =>
  b.beforeRoutes
    ? (text: string) => {
        if (!ROUTES.test(text))
          throw new PlanError(`"registerRoutes(ctx.http)" satırı bulunamadı; şu satırları elle ekleyin: ${b.lines.join('; ')}`)
        return text.replace(ROUTES, (all, indent: string) => `${b.lines.map((l) => `${indent}${l}\n`).join('')}${all}`)
      }
    : insertAt(b.marker, b.lines)

/** Tanımdan üretir (tanım dosyası ve arayüz). */
export function makeEntityFrom(o: Target): Plan {
  const e = describe(o)
  const { c, dir } = e
  const tables = [c, ...(c.lines ? [c.lines.entity] : [])]
  for (const x of tables) assertNewTable(e, x.table)
  const plan = new Plan(o.root)
  const at = (path: string) => join(dir, path)
  for (const [path, content] of e.files) plan.create(at(path), content)
  plan.create(
    at(`infrastructure/migrations/${nextMigration(at('infrastructure/migrations'))}_create_${c.table}.sql`),
    tpl.migration(c) + (c.lines ? `${lineTpl.linesTable(c).join('\n')}\n` : '')
  )
  declare(plan, e, tables.map((x) => x.table))
  for (const x of tables) bindTable(plan, e, x)
  if (hasNumber(c)) plan.edit(at('index.ts'), (text) => defineSequence(text, tpl.sequenceName(c)))
  plan.edit(at(WORKSPACE), (text) => addContractImport(text, `List${c.pluralPascal}`))
  for (const b of e.blocks) if (b.lines.length) plan.edit(at(b.path), insertBlock(b))
  return plan
}

/**
 * Üretilmiş kaydı yeni tanıma taşır: alan, durum, düğme, seçenek, hazır kayıt ekler; etiket ve
 * varsayılanları değiştirir. Elle eklenen iş kuralları kalır (merge.ts). Tablo değişiyorsa yeni
 * migration yazılır. Alan silme ve tür değiştirme veri kaybettirir, bu yüzden reddedilir.
 */
export function updateEntityFrom(o: Target & { readonly backfill?: Backfill }): Plan {
  const path = join(o.root, o.addons ?? 'addons', o.module, definitionPath(o.definition.name))
  if (!KEBAB.test(o.definition.name) || !existsSync(path))
    throw new PlanError(`"${o.definition.name}": tanım dosyası yok; yalnızca builder ile üretilmiş kayıt değiştirilir.`)
  const old = readDefinition(readFileSync(path, 'utf8'))
  if (o.definition.plural !== undefined && o.definition.plural !== old.plural)
    throw new PlanError('çoğul ad (tablo ve adresler) sonradan değiştirilemez')
  const before = describe({ ...o, definition: old })
  const after = describe({ ...o, definition: { ...o.definition, ...(old.plural ? { plural: old.plural } : {}) } })
  const added = addedFields(before.c.fields, after.c.fields)
  checkMachineChange(before.c.machine, after.c.machine)
  checkLinesChange(before.c.lines, after.c.lines)
  checkAccessChange(before.c.access, after.c.access)
  checkOutputChange(before.c.output, after.c.output)
  checkFeaturesChange(before.c.features, after.c.features)
  if (before.c.seeds && !after.c.seeds) throw new PlanError('hazır kayıtların tümü sonradan kaldırılamaz')
  const { c, dir } = after
  const plan = new Plan(o.root)
  const at = (file: string) => join(dir, file)
  for (const [file, content] of after.files) {
    const base = before.files.get(file)
    if (base === undefined) plan.create(at(file), content)
    // Tanım dosyası birleştirilmez: elle değiştirilmiş olsa da son tanım geçerlidir.
    else if (file === definitionPath(c.name)) plan.edit(at(file), () => content)
    else plan.merge(at(file), base, content)
  }
  // Kaldırılan dinleyici ya da panelin dosyaları silinir; elle değiştirilmiş dosya silinmez, hata verir.
  for (const [file, content] of before.files) if (!after.files.has(file)) plan.remove(at(file), content)
  const newMachine = after.c.machine && !before.c.machine
  const [headerFill, lineFill] = splitBackfill(o.backfill ?? {})
  const lines = lineChanges(before.c, c, lineFill)
  const approval = tpl.approvalColumns(before.c).length ? [] : tpl.approvalColumns(c)
  const uniques = tpl.alterUniques(before.c, c)
  const more = [...uniques, ...approval.map((sql) => `ALTER TABLE ${c.table} ADD COLUMN ${sql};`), ...lines.sql]
  const sealed = sealedLater(before.c.fields, c.fields)
  if (added.length || newMachine || more.length || sealed.length)
    plan.create(
      at(`infrastructure/migrations/${nextMigration(at('infrastructure/migrations'))}_update_${c.table}.sql`),
      tpl.alterMigration(
        c,
        alterColumns(added, headerFill, (f) => c.relations[f.name]?.table),
        !!newMachine,
        more,
        sealed
      )
    )
  else alterColumns([], headerFill)
  if (lines.table) assertNewTable(after, lines.table.table)
  declare(plan, after, lines.table ? [lines.table.table] : [])
  if (lines.table) bindTable(plan, after, lines.table)
  if (tableOptions(c) !== tableOptions(before.c)) plan.edit(at('infrastructure/tables.ts'), sealTable(before.c, c))
  if (hasNumber(c) && !hasNumber(before.c))
    plan.edit(at('index.ts'), (text) => defineSequence(text, tpl.sequenceName(c)))
  after.blocks.forEach((b, i) => {
    const previous = before.blocks[i]!.lines
    if (previous.join('\n') !== b.lines.join('\n'))
      plan.edit(at(b.path), (text) => replaceBlock(text, previous, b.lines, insertBlock(b)))
  })
  return plan
}

/** Tablo bağlantısındaki şifreli kolonları yeniler; satır elle değiştirilmişse söyler. */
const sealTable = (before: tpl.EntityContext, after: tpl.EntityContext) => (text: string) => {
  const [old, now] = [before, after].map((c) => `<${c.pascal}Row>(${q(c.table)}${tableOptions(c)})`) as [string, string]
  if (!text.includes(old)) throw new PlanError(`infrastructure/tables.ts: "data.table${old}" bulunamadı; elle "data.table${now}" yapın.`)
  return text.replace(old, () => now)
}

const LINES_PREFIX = 'lines.'
/** "lines.qty" anahtarı satır alanına, öbürleri başlığa aittir. */
function splitBackfill(backfill: Backfill): [Backfill, Backfill] {
  const all = Object.entries(backfill)
  return [
    Object.fromEntries(all.filter(([k]) => !k.startsWith(LINES_PREFIX))),
    Object.fromEntries(all.flatMap(([k, v]) => (k.startsWith(LINES_PREFIX) ? [[k.slice(LINES_PREFIX.length), v]] : []))),
  ]
}

/** Satır tablosundaki değişiklik: yeni tablo ya da eklenen kolonlar, tutar ve toplamlar. */
function lineChanges(
  before: tpl.EntityContext,
  after: tpl.EntityContext,
  backfill: Backfill
): { readonly sql: string[]; readonly table?: tpl.EntityContext } {
  const [old, now] = [before.lines, after.lines]
  const added = old && now ? addedFields(old.fields, now.fields) : []
  const columns = alterColumns(added, backfill, (f) => now?.entity.relations[f.name]?.table)
  if (!now) return { sql: [] }
  const totals = lineTpl.alterTotals(after, now.totals.filter((t) => !old?.totals.some((x) => x.field === t.field)))
  return old
    ? { sql: [...lineTpl.alterLines(after, columns, { amount: !!now.amount && !old.amount }), ...totals] }
    : { sql: [...totals, ...lineTpl.linesTable(after)], table: now.entity }
}

const SCOPED_TABLE_IMPORT = /import\s+(?:type\s+)?\{[^}]*\bScopedTable\b[^}]*\}\s+from\s+'@atlas\/sdk'/

/**
 * Modüller iki yerleşimde gelir:
 * - module:new düzeni: tablo tipleri `application/tables.ts`, index.ts'te `const t = xTables(ctx.data)`;
 * - elle büyüyen düzen (stock gibi): tablo tipleri `application/rows.ts` gibi bir dosyada, index.ts'te
 *   `const deps: XDeps = { t: xTables(ctx.data), ... }`.
 * Tablo tipleri dosyası `// atlas:table-types` işaretçisiyle bulunur; tablolara erişim ifadesi
 * index.ts'teki `xTables(ctx.data)` çağrısından çıkarılır.
 */
export function moduleLayout(dir: string, label: string): { tableTypes: string; tablesType: string; tables: string } {
  const appDir = join(dir, 'application')
  let tableTypes = 'application/tables.ts'
  if (!existsSync(join(dir, tableTypes))) {
    const found = existsSync(appDir)
      ? readdirSync(appDir)
          .filter((f) => f.endsWith('.ts'))
          .sort()
          .filter((f) => /^[ \t]*\/\/ atlas:table-types\b/m.test(readFileSync(join(appDir, f), 'utf8')))
      : []
    if (found.length !== 1)
      throw new PlanError(
        found.length
          ? `${label}/application altında birden çok "atlas:table-types" işaretçisi var (${found.join(', ')}); yalnızca birinde bırakın.`
          : `${label}: tablo tipleri dosyası bulunamadı. application/tables.ts oluşturun ya da tablo arayüzünün ` +
              `(ör. application/rows.ts içindeki "interface ...Tables") sonuna "// atlas:table-types" satırı ekleyin.`
      )
    tableTypes = `application/${found[0]}`
  }
  const indexPath = join(dir, 'index.ts')
  const index = existsSync(indexPath) ? readFileSync(indexPath, 'utf8') : ''
  const direct = /\bconst\s+(\w+)\s*(?::[^=]+)?=\s*\w+Tables\(ctx\.data\)/.exec(index)
  const nested = /\bconst\s+(\w+)\s*(?::[^=]+)?=\s*\{[^}]*?\b(\w+)\s*:\s*\w+Tables\(ctx\.data\)/.exec(index)
  const tables = direct ? direct[1]! : nested ? `${nested[1]}.${nested[2]}` : undefined
  if (!tables)
    throw new PlanError(
      `${label}/index.ts içinde tabloların bağlandığı satır bulunamadı. ` +
        `"const t = xTables(ctx.data)" ya da "const deps = { t: xTables(ctx.data), ... }" biçiminde olmalı.`
    )
  // İşaretçiyi taşıyan arayüz: ondan önceki son "interface ...Tables"
  const types = existsSync(join(dir, tableTypes)) ? readFileSync(join(dir, tableTypes), 'utf8') : ''
  const before = types.slice(0, Math.max(0, types.search(/^[ \t]*\/\/ atlas:table-types\b/m)))
  const tablesType = [...before.matchAll(/\binterface\s+(\w+)/g)].at(-1)?.[1] ?? `${pascal(basename(dir))}Tables`
  return { tableTypes, tablesType, tables }
}

const readManifest = (addonsDir: string, id: string) =>
  JSON.parse(readFileSync(join(addonsDir, id, 'module.json'), 'utf8')) as Manifest

/** Hedef modülün sürümünden aralık: 1.2.0 → ^1.0.0, 0.7.0 → ^0.7.0 */
function versionRange(addonsDir: string, id: string): string {
  const [major = '0', minor = '0'] = (readManifest(addonsDir, id).version ?? '0.1.0').split('.')
  return major === '0' ? `^0.${minor}.0` : `^${major}.0.0`
}

/** Bağlantı zorunlu bağımlılık ister: isteğe bağlı ya da döngü kuran modüle bağlanılmaz. */
function assertDependable(addonsDir: string, manifest: Manifest, id: string): void {
  if (manifest.dependencies?.optional?.[id])
    throw new PlanError(
      `"${id}" bu modülde isteğe bağlı bağımlılık; kayıt bağlantısı için module.json içinde zorunlu (required) yapın.`
    )
  const seen = new Set<string>()
  const visit = (current: string): boolean => {
    if (current === manifest.id) return true
    if (seen.has(current) || !existsSync(join(addonsDir, current, 'module.json'))) return false
    seen.add(current)
    const d = readManifest(addonsDir, current).dependencies
    return Object.keys({ ...d?.required, ...d?.optional }).some(visit)
  }
  if (visit(id)) throw new PlanError(`"${id}" modülü zaten "${manifest.id}" modülüne bağımlı; bağlantı döngü kurar.`)
}

/**
 * Bu modülden bağlantı kurulabilecek kayıt türleri. Döngü kuracak modüller listelenmez; isteğe bağlı
 * bağımlılıklar nedeniyle birlikte döner.
 */
export function relationChoices(o: {
  readonly root: string
  readonly module: string
  readonly addons?: string
}): RelationChoice[] {
  const addonsDir = join(o.root, o.addons ?? 'addons')
  const manifest = readManifest(addonsDir, o.module)
  const reasons = new Map<string, string | undefined>([[o.module, undefined]])
  const problem = (module: string) => {
    if (!reasons.has(module))
      try {
        assertDependable(addonsDir, manifest, module)
        reasons.set(module, undefined)
      } catch (error) {
        reasons.set(module, (error as Error).message)
      }
    return reasons.get(module)
  }
  return listRelationTargets({ addonsDir, moduleId: o.module }).flatMap((choice) => {
    const blocked = problem(choice.module)
    if (!blocked) return [choice]
    return manifest.dependencies?.optional?.[choice.module] ? [{ ...choice, blocked }] : []
  })
}

/**
 * Modülün erişebildiği sözleşmeler (arayüz ve contracts:list). Komut ve panel yalnızca daha temel modülde
 * kullanılır; isteğe bağlı bağımlılıkta yalnızca olay dinlenir.
 */
export function contractChoices(o: { readonly root: string; readonly module: string; readonly addons?: string }): ContractChoices {
  const addonsDir = join(o.root, o.addons ?? 'addons')
  const manifest = readManifest(addonsDir, o.module)
  const out = { commands: [], events: [], slots: [] } as { [K in keyof ContractChoices]: Array<ContractChoices[K][number]> }
  for (const module of readdirSync(addonsDir).sort()) {
    if (!existsSync(join(addonsDir, module, 'module.json'))) continue
    let blocked: string | undefined
    if (module !== o.module)
      try {
        assertDependable(addonsDir, manifest, module)
      } catch (error) {
        if (!manifest.dependencies?.optional?.[module]) continue
        blocked = (error as Error).message
      }
    const c = moduleContracts(addonsDir, module)
    const mark = <T extends { readonly blocked?: string }>(list: readonly T[]) => (blocked ? list.map((x) => ({ ...x, blocked })) : list)
    out.commands.push(...mark(c.commands))
    out.events.push(...c.events)
    out.slots.push(...mark(c.slots))
  }
  return out
}

/**
 * Başka modülün kaydı sorgu yoluyla okunur; sorgu yolu boot'ta bağlanır (sales, purchase, stock kalıbı).
 * index.ts'te `bus` yoksa eklenir, varsa dokunulmaz.
 */
function ensureBus(text: string, moduleId: string): string {
  if (/\bconst bus = \(\)/.test(text)) return text
  const replace = (source: string, pattern: RegExp, value: string) => {
    if (!pattern.test(source))
      throw new PlanError(
        `sorgu yolu (bus) eklenemedi: ${pattern.source} kalıbı bulunamadı; bus tanımını elle ekleyin.`
      )
    return source.replace(pattern, () => value)
  }
  let out = replace(
    text,
    /import \{ defineModule \} from '@atlas\/sdk'/,
    "import { defineModule, type QueryBus } from '@atlas/sdk'"
  )
  out = replace(
    out,
    /^export default defineModule\(\{\n {2}register\(ctx\) \{\n/m,
    `let queryBus: QueryBus | undefined

export default defineModule({
  register(ctx) {
    // Başka modüllerin kayıtları sorguyla okunur; sorgu yolu boot'ta bağlanır.
    const bus = () => {
      if (!queryBus) throw new Error(${q(`${moduleId} modülü henüz hazır değil`)})
      return queryBus
    }
`
  )
  return replace(out, /^ {2}boot\(ctx\) \{\n/m, '  boot(ctx) {\n    queryBus = ctx.queries\n')
}

const COMMAND_BUS = /\bconst (commandsBus|commandBus) = \(\)/
/** Modülün komut yolu işlevi; elle yazılmış modüllerde iki ad kullanılır. */
const commandBusName = (index: string) => COMMAND_BUS.exec(index)?.[1] ?? 'commandsBus'

/** Başka modülün komutu komut yoluyla çalışır; ensureBus ile aynı kalıp. */
function ensureCommandBus(text: string, moduleId: string): string {
  if (COMMAND_BUS.test(text)) return text
  const replace = (source: string, pattern: RegExp, value: (match: string, group: string) => string) => {
    if (!pattern.test(source))
      throw new PlanError(`komut yolu (commandsBus) eklenemedi: ${pattern.source} kalıbı bulunamadı; tanımı elle ekleyin.`)
    return source.replace(pattern, value)
  }
  let out = replace(text, /import \{ (defineModule[^}]*?) \} from '@atlas\/sdk'/, (all, names) =>
    /\bCommandBus\b/.test(names)
      ? all
      : `import { ${['defineModule', 'type CommandBus', ...names.split(',').map((n) => n.trim()).filter((n) => n !== 'defineModule')].join(', ')} } from '@atlas/sdk'`
  )
  out = replace(out, /^(?:let \w+: QueryBus \| undefined\n\n?)?(?=(?:\/\*\*[\s\S]*?\*\/\n)?export default defineModule)/m, (all) =>
    `${all.trimEnd()}${all ? '\n' : ''}let commandBus: CommandBus | undefined\n\n`
  )
  out = replace(out, /^ {2}register\(ctx\) \{\n/m, (all) => `${all}    // Başka modüllerin komutları aynı transaction'da çalışır; komut yolu boot'ta bağlanır.
    const commandsBus = () => {
      if (!commandBus) throw new Error(${q(`${moduleId} modülü henüz hazır değil`)})
      return commandBus
    }
`)
  return replace(out, /^ {2}boot\(ctx\) \{\n/m, (all) => `${all}    commandBus = ctx.commands\n`)
}

/** Çalışma alanının contracts import'una ad ekler; import tek ya da çok satırlı olabilir, yoksa yenisi yazılır. */
export function addContractImport(text: string, name: string): string {
  const re = /import \{([^}]*)\} from '\.\.\/\.\.\/\.\.\/contracts\/index\.ts'/
  const m = re.exec(text)
  if (!m) return insertAt('imports', `import { ${name} } from '../../../contracts/index.ts'`)(text)
  const names = [...m[1]!.split(',').map((n) => n.trim()), name].filter(Boolean).sort()
  const list = m[1]!.includes('\n') ? `\n${names.map((n) => `  ${n},\n`).join('')}` : ` ${names.join(', ')} `
  return text.replace(re, () => `import {${list}} from '../../../contracts/index.ts'`)
}

/** Tabloyu tablo tiplerine ve infrastructure/tables.ts'e bağlar. */
export function addTable(
  plan: Plan,
  dir: string,
  lay: { readonly tableTypes: string },
  t: { readonly prop: string; readonly row: string; readonly file: string; readonly table: string; readonly options?: string }
): void {
  plan.edit(join(dir, lay.tableTypes), (text) =>
    insertAt(
      'table-types',
      `${t.prop}: ScopedTable<${t.row}>`
    )(
      addImport(
        'row-imports',
        `import type { ${t.row} } from './${t.file}.ts'`
      )(SCOPED_TABLE_IMPORT.test(text) ? text : `import type { ScopedTable } from '@atlas/sdk'\n${text}`)
    )
  )
  plan.edit(join(dir, 'infrastructure/tables.ts'), (text) =>
    insertAt(
      'tables',
      `${t.prop}: data.table<${t.row}>(${q(t.table)}${t.options ?? ''}),`
    )(insertAt('row-imports', `import type { ${t.row} } from '../application/${t.file}.ts'`)(text))
  )
}

/** Numara serisi rotalardan önce tanımlanır. */
function defineSequence(text: string, name: string): string {
  const line = /^([ \t]*)registerRoutes\(ctx\.http\)/m
  if (!line.test(text))
    throw new PlanError(
      `numara serisi eklenemedi: "registerRoutes(ctx.http)" satırı bulunamadı; ctx.sequences.define(${name}) satırını elle ekleyin.`
    )
  return text.replace(line, (all, indent: string) => `${indent}ctx.sequences.define(${name})\n${all}`)
}

/** İşaretçi varsa önüne, yoksa dosyadaki son import satırının arkasına ekler. */
function addImport(marker: string, line: string) {
  return (text: string): string => {
    if (new RegExp(`^[ \\t]*// atlas:${marker}\\b`, 'm').test(text)) return insertAt(marker, line)(text)
    let end = 0
    for (const m of text.matchAll(/^import\b[\s\S]*?\bfrom\s+['"][^'"]+['"];?[ \t]*$/gm)) end = m.index + m[0].length
    return end ? `${text.slice(0, end)}\n${line}${text.slice(end)}` : `${line}\n${text}`
  }
}

/** Sıradaki migration numarası: 0001, 0002, ... */
export function nextMigration(dir: string): string {
  const used = existsSync(dir)
    ? readdirSync(dir)
        .map((f) => /^(\d{4})_/.exec(f)?.[1])
        .filter((n): n is string => !!n)
        .map(Number)
    : []
  return String((used.length ? Math.max(...used) : 0) + 1).padStart(4, '0')
}
