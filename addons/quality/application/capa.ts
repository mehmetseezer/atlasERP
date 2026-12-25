/**
 * DÖF kayıtları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  openStates,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateCapa,
  DeleteCapa,
  GetCapa,
  ListCapas,
  PageCapas,
  UpdateCapa,
  AnalyzeCapa,
  ActCapa,
  VerifyCapa,
  CloseCapa,
  ReopenCapa,
  CapaMachine,
  type CapaStatus,
  type CapaType,
  type CapaAnalysisMethod,
  type CapaEffective,
  type CapaDto,
  type CapaInput,
} from '../contracts/index.ts'
import { signalCapa } from './capa-signals.ts'

export type CapaRow = {
  id: string
  company_id: string
  number: string
  subject: string
  type: string
  owner_id: string
  due_on: string | null
  problem: string
  analysis_method: string
  why1: string
  why2: string
  why3: string
  why4: string
  why5: string
  cause_people: string
  cause_method: string
  cause_machine: string
  cause_material: string
  cause_measurement: string
  cause_environment: string
  root_cause: string
  check_on: string | null
  effective: string | null
  check_note: string
  closed_on: string | null
  status: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'quality.capa.read' } as const
const CREATE = { permission: 'quality.capa.create' } as const
const UPDATE = { permission: 'quality.capa.update' } as const
const DELETE = { permission: 'quality.capa.delete' } as const
const RESOURCE = 'quality.capa'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const CapaSequence = {
  code: RESOURCE,
  pattern: 'DOF-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'DÖF',
} as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toCapa(r: CapaRow): CapaDto {
  return {
    id: r.id,
    number: r.number,
    subject: r.subject,
    type: r.type as CapaType,
    ownerId: r.owner_id,
    dueOn: r.due_on,
    problem: r.problem,
    analysisMethod: r.analysis_method as CapaAnalysisMethod,
    why1: r.why1,
    why2: r.why2,
    why3: r.why3,
    why4: r.why4,
    why5: r.why5,
    causePeople: r.cause_people,
    causeMethod: r.cause_method,
    causeMachine: r.cause_machine,
    causeMaterial: r.cause_material,
    causeMeasurement: r.cause_measurement,
    causeEnvironment: r.cause_environment,
    rootCause: r.root_cause,
    checkOn: r.check_on,
    effective: r.effective as CapaEffective | null,
    checkNote: r.check_note,
    closedOn: r.closed_on,
    status: r.status as CapaStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readCapaInput(r: InputReader): CapaInput {
  const subject = r.text('subject', { required: true, max: 200 }) ?? ''
  const type = r.text('type', { required: true, pattern: /^(corrective|preventive)$/, patternMessage: 'listeden bir değer seçin' }) || undefined
  const ownerId = r.text('ownerId', { required: true, pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const dueOn = r.text('dueOn', { max: 10, pattern: DATE, patternMessage: 'YYYY-AA-GG biçiminde tarih' }) || undefined
  const problem = r.text('problem', { required: true, max: 2000 }) ?? ''
  const analysisMethod = r.text('analysisMethod', { required: true, pattern: /^(five_why|fishbone|other)$/, patternMessage: 'listeden bir değer seçin' }) || undefined
  const why1 = r.text('why1', { max: 200 }) ?? ''
  const why2 = r.text('why2', { max: 200 }) ?? ''
  const why3 = r.text('why3', { max: 200 }) ?? ''
  const why4 = r.text('why4', { max: 200 }) ?? ''
  const why5 = r.text('why5', { max: 200 }) ?? ''
  const causePeople = r.text('causePeople', { max: 2000 }) ?? ''
  const causeMethod = r.text('causeMethod', { max: 2000 }) ?? ''
  const causeMachine = r.text('causeMachine', { max: 2000 }) ?? ''
  const causeMaterial = r.text('causeMaterial', { max: 2000 }) ?? ''
  const causeMeasurement = r.text('causeMeasurement', { max: 2000 }) ?? ''
  const causeEnvironment = r.text('causeEnvironment', { max: 2000 }) ?? ''
  const rootCause = r.text('rootCause', { max: 2000 }) ?? ''
  // Koşulu sağlanmayan alan formda görünmez ve boş kaydedilir.
  const shown = {
    why1: ['five_why'].includes(analysisMethod ?? ''),
    why2: ['five_why'].includes(analysisMethod ?? ''),
    why3: ['five_why'].includes(analysisMethod ?? ''),
    why4: ['five_why'].includes(analysisMethod ?? ''),
    why5: ['five_why'].includes(analysisMethod ?? ''),
    causePeople: ['fishbone'].includes(analysisMethod ?? ''),
    causeMethod: ['fishbone'].includes(analysisMethod ?? ''),
    causeMachine: ['fishbone'].includes(analysisMethod ?? ''),
    causeMaterial: ['fishbone'].includes(analysisMethod ?? ''),
    causeMeasurement: ['fishbone'].includes(analysisMethod ?? ''),
    causeEnvironment: ['fishbone'].includes(analysisMethod ?? ''),
  }
  return {
    subject,
    type: type as CapaType,
    ownerId: ownerId as string,
    ...(dueOn !== undefined ? { dueOn } : {}),
    problem,
    analysisMethod: analysisMethod as CapaAnalysisMethod,
    why1: shown.why1 ? why1 : '',
    why2: shown.why2 ? why2 : '',
    why3: shown.why3 ? why3 : '',
    why4: shown.why4 ? why4 : '',
    why5: shown.why5 ? why5 : '',
    causePeople: shown.causePeople ? causePeople : '',
    causeMethod: shown.causeMethod ? causeMethod : '',
    causeMachine: shown.causeMachine ? causeMachine : '',
    causeMaterial: shown.causeMaterial ? causeMaterial : '',
    causeMeasurement: shown.causeMeasurement ? causeMeasurement : '',
    causeEnvironment: shown.causeEnvironment ? causeEnvironment : '',
    rootCause,
  }
}

const columnsOf = (input: CapaInput) => ({
    subject: input.subject,
    type: input.type,
    owner_id: input.ownerId,
    due_on: input.dueOn ?? null,
    problem: input.problem,
    analysis_method: input.analysisMethod,
    why1: input.why1 ?? '',
    why2: input.why2 ?? '',
    why3: input.why3 ?? '',
    why4: input.why4 ?? '',
    why5: input.why5 ?? '',
    cause_people: input.causePeople ?? '',
    cause_method: input.causeMethod ?? '',
    cause_machine: input.causeMachine ?? '',
    cause_material: input.causeMaterial ?? '',
    cause_measurement: input.causeMeasurement ?? '',
    cause_environment: input.causeEnvironment ?? '',
    root_cause: input.rootCause ?? '',
})

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends CapaInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError('Geçersiz girdi', [{ path: 'custom', message: 'alan kodu → değer nesnesi olmalı' }])
  return { ...value, custom: custom as Record<string, unknown> }
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/capa-refs.ts). */
export interface CapaRefs {
  ownerId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. Kullanıcının kendisi, kullanıcı listesini görme izni olmasa da seçilebilir. */
async function assertRefs(refs: CapaRefs, input: CapaInput, before?: CapaRow, me?: string | null) {
  const links = [
    { path: 'ownerId', value: input.ownerId, old: before?.owner_id, find: (id: string) => (id === me ? Promise.resolve(true) : refs.ownerId(id)) },
  ]
  const issues: Array<{ path: string; message: string }> = []
  for (const { path, value, old, find } of links) {
    if (!value || value === old) continue
    const found = await find(value).catch((error: unknown) => {
      if (error instanceof NotFoundError) return undefined
      throw error
    })
    if (!found) issues.push({ path, message: 'kayıt bulunamadı' })
  }
  if (issues.length) throw new ValidationError('Geçersiz girdi', issues)
}

/** Geçmişte görünen alan farkı */
export const capaChanges = (before: CapaRow, after: CapaRow) =>
  auditDiff({ ...toCapa(before) }, { ...toCapa(after) }, ['subject', 'type', 'ownerId', 'dueOn', 'problem', 'analysisMethod', 'why1', 'why2', 'why3', 'why4', 'why5', 'causePeople', 'causeMethod', 'causeMachine', 'causeMaterial', 'causeMeasurement', 'causeEnvironment', 'rootCause', 'checkOn', 'effective', 'checkNote', 'closedOn', 'status'])

const statusLabel = (id: string) => CapaMachine.states.find((st) => st.id === id)?.label ?? id

function assertEditable(row: CapaRow) {
  if (!(CapaMachine.editable as readonly string[]).includes(row.status))
    throw new ValidationError(`"${statusLabel(row.status)}" durumundaki kayıt değiştirilemez.`, [])
}

/** Silme yalnızca başlangıç durumunda. */
function assertDeletable(row: CapaRow) {
  if (row.status !== CapaMachine.initial)
    throw new ValidationError(`Yalnızca "${statusLabel(CapaMachine.initial)}" durumundaki kayıt silinebilir (şu an: ${statusLabel(row.status)}).`, [])
}

/** Düğmeden önce dolu olması gereken alanlar: kolon ve ekrandaki adı */
const REQUIRED: Partial<Record<(typeof CapaMachine.transitions)[number]['id'], ReadonlyArray<readonly [keyof CapaRow, string]>>> = {
  'act': [['root_cause', 'Kök neden']],
}
/** Düğme için doldurulması gereken alanların adları */
export const missingCapaFields = (row: CapaRow, id: keyof typeof REQUIRED): string[] =>
  (REQUIRED[id] ?? []).filter(([column]) => row[column] === null || row[column] === '').map(([, label]) => label)
function assertFilled(row: CapaRow, id: keyof typeof REQUIRED) {
  const missing = missingCapaFields(row, id)
  if (missing.length) throw new ValidationError(`Önce şu alanları doldurup kaydedin: ${missing.join(', ')}.`, [])
}

/** Düğmenin sorduğu bilgiler; durumla birlikte kayda yazılır. Verilmeyen isteğe bağlı bilgi değişmez. */
const ASKED: Partial<Record<(typeof CapaMachine.transitions)[number]['id'], (r: InputReader) => Partial<CapaRow>>> = {
  'verify': (r) => {
    const checkOn = r.text('checkOn', { max: 10, pattern: DATE, patternMessage: 'YYYY-AA-GG biçiminde tarih' }) || undefined
    return {
      ...(r.has('checkOn') ? { check_on: checkOn ?? null } : {}),
    }
  },
  'close': (r) => {
    const checkNote = r.text('checkNote', { max: 2000 }) ?? ''
    return {
      ...(r.has('checkNote') ? { check_note: checkNote } : {}),
    }
  },
  'reopen': (r) => {
    const checkNote = r.text('checkNote', { required: true, max: 2000 }) ?? ''
    return {
      check_note: checkNote,
    }
  },
}
/** Durum geçişi girdisi; `asked` doğrulanmış kolon değerleridir. */
interface StepInput {
  readonly id: string
  readonly version: number
  readonly asked?: Partial<CapaRow>
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  table: ScopedTable<CapaRow>,
  command: CommandHandlerRegistration<StepInput, CapaDto>['command'],
  id: (typeof CapaMachine.transitions)[number]['id']
): CommandHandlerRegistration<StepInput, CapaDto> {
  const step = CapaMachine.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: `quality.capa.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const asked = ASKED[id]?.(r)
      r.done()
      return { id: recordId, version, ...(asked ? { asked } : {}) }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError('DÖF bulunamadı.')
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(`"${step.label}" bu durumda yapılamaz (şu an: ${statusLabel(before.status)}).`, [])
      const current = { ...before, ...input.asked }
      assertFilled(current, id)
      const patch = { ...input.asked, status: step.to, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: CapaRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, capaChanges(before, after))
      await signalCapa(ctx, id, toCapa(after), toCapa(before))
      return toCapa(after)
    },
  }
}

export function capaQueryHandlers(table: ScopedTable<CapaRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, CapaDto[]> = {
    query: ListCapas,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toCapa)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<CapaDto>> = {
    query: PageCapas,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }], open: [{ status: { in: openStates(CapaMachine) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { number: 'number', subject: 'subject', ownerId: 'owner_id' }
      )
      return { ...found, rows: found.rows.map(toCapa) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, CapaDto> = {
    query: GetCapa,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError('DÖF bulunamadı.')
      return toCapa(row)
    },
  }
  return [list, page, get]
}

export function capaCommandHandlers(table: ScopedTable<CapaRow>, refs: CapaRefs) {
  const create: CommandHandlerRegistration<CapaInput, CapaDto> = {
    command: CreateCapa,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = withCustom(readCapaInput(r), input)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input, undefined, ctx.principal?.userId)
      const now = ctx.now().toISOString()
      const row: CapaRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(CapaSequence.code),
        ...columnsOf(input),
        check_on: null,
        effective: null,
        check_note: '',
        closed_on: null,
        status: CapaMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      if (input.custom) await ctx.customFields.set(RESOURCE, row.id, input.custom, { complete: true })
      ctx.audit.resource(RESOURCE, row.id)
      await signalCapa(ctx, 'create', toCapa(row))
      return toCapa(row)
    },
  }

  const update: CommandHandlerRegistration<CapaInput & { id: string; version: number }, CapaDto> = {
    command: UpdateCapa,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = withCustom(readCapaInput(r), input)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError('DÖF bulunamadı.')
      assertEditable(before)
      await assertRefs(refs, input, before, ctx.principal?.userId)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      const after: CapaRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, capaChanges(before, after))
      await signalCapa(ctx, 'update', toCapa(after), toCapa(before))
      return toCapa(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteCapa,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError('DÖF bulunamadı.')
      assertDeletable(row)
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.', { cause: error })
        throw error
      }
      await ctx.customFields.remove(RESOURCE, row.id)
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove, transition(table, AnalyzeCapa, 'analyze'), transition(table, ActCapa, 'act'), transition(table, VerifyCapa, 'verify'), transition(table, CloseCapa, 'close'), transition(table, ReopenCapa, 'reopen')]
}
