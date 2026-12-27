/**
 * Fırsatlar: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __, translated } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  localDate,
  matchesAny,
  multiplyDecimals,
  openStates,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
  type TableFilter,
} from '@atlas/sdk'
import {
  CreateOpportunity,
  DeleteOpportunity,
  GetOpportunity,
  ListOpportunities,
  UpdateOpportunity,
  QuoteOpportunity,
  WinOpportunity,
  LoseOpportunity,
  ReopenOpportunity,
  OpportunityMachine,
  MoveOpportunity,
  PageOpportunities,
  type OpportunityStatus,
  type OpportunityDto,
  type OpportunityDetailDto,
  type OpportunityDocumentInput,
  type OpportunityInput,
} from '../contracts/index.ts'
import { opportunityTotals, opportunityProblems } from '../domain/opportunity.ts'
import {
  assertOpportunityLineRefs,
  findOpportunityLines,
  readOpportunityLines,
  saveOpportunityLines,
  withOpportunityTotals,
  type OpportunityLineRefs,
  type OpportunityLineRow,
} from './opportunity-line.ts'
import { signalOpportunity } from './opportunity-signals.ts'
import type { TeamDirectory } from './team-directory.ts'

export type OpportunityRow = {
  id: string
  company_id: string
  number: string
  name: string
  partner_id: string
  stage_id: string
  expected_revenue: string | null
  expected_close: string | null
  probability: number | null
  owner_id: string | null
  campaign_id: string | null
  quotation_id: string | null
  lost_reason_id: string | null
  lost_note: string
  status: string
  amount_total: string | null
  /** Kazanıldığı ya da kaybedildiği gün */
  closed_on: string | null
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'crm.opportunity.read' } as const
const CREATE = { permission: 'crm.opportunity.create' } as const
const UPDATE = { permission: 'crm.opportunity.update' } as const
const DELETE = { permission: 'crm.opportunity.delete' } as const
const RESOURCE = 'crm.opportunity'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const OpportunitySequence = translated({
  code: RESOURCE,
  pattern: 'FR-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Fırsat',
} as const)
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toOpportunity(r: OpportunityRow): OpportunityDto {
  return {
    id: r.id,
    number: r.number,
    name: r.name,
    partnerId: r.partner_id,
    stageId: r.stage_id,
    expectedRevenue: r.expected_revenue,
    expectedClose: r.expected_close,
    probability: r.probability,
    ownerId: r.owner_id,
    campaignId: r.campaign_id,
    quotationId: r.quotation_id,
    lostReasonId: r.lost_reason_id,
    lostNote: r.lost_note,
    status: r.status as OpportunityStatus,
    amountTotal: r.amount_total ?? '0',
    closedOn: r.closed_on,
    weightedRevenue: multiplyDecimals(r.expected_revenue, r.probability, { percent: true }),
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readOpportunityInput(r: InputReader): OpportunityInput {
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const partnerId = r.text('partnerId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const stageId = r.text('stageId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const expectedRevenue = r.text('expectedRevenue', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  const expectedClose = r.text('expectedClose', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const probability = r.int('probability', { min: 0 })
  const ownerId = r.text('ownerId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const campaignId = r.text('campaignId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const quotationId = r.text('quotationId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const lostReasonId = r.text('lostReasonId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const lostNote = r.text('lostNote', { max: 2000 }) ?? ''
  return {
    name,
    partnerId: partnerId as string,
    stageId: stageId as string,
    ...(expectedRevenue !== undefined ? { expectedRevenue } : {}),
    ...(expectedClose !== undefined ? { expectedClose } : {}),
    ...(probability !== undefined ? { probability } : {}),
    ...(ownerId !== undefined ? { ownerId } : {}),
    ...(campaignId !== undefined ? { campaignId } : {}),
    ...(quotationId !== undefined ? { quotationId } : {}),
    ...(lostReasonId !== undefined ? { lostReasonId } : {}),
    lostNote,
  }
}

const columnsOf = (input: OpportunityInput) => ({
    name: input.name,
    partner_id: input.partnerId,
    stage_id: input.stageId,
    expected_revenue: input.expectedRevenue ?? null,
    expected_close: input.expectedClose ?? null,
    probability: input.probability ?? null,
    owner_id: input.ownerId ?? null,
    campaign_id: input.campaignId ?? null,
    quotation_id: input.quotationId ?? null,
    lost_reason_id: input.lostReasonId ?? null,
    lost_note: input.lostNote ?? '',
})

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends OpportunityInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'custom', message: __('alan kodu → değer nesnesi olmalı') }])
  return { ...value, custom: custom as Record<string, unknown> }
}

/** Aşama kaydından okunan değerler */
export interface StageIdValues {
  readonly label: string
  readonly probability: number
  readonly requiresRevenue: boolean
  readonly requiresClose: boolean
}
/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/opportunity-refs.ts). */
export interface OpportunityRefs {
  partnerId(id: string): Promise<unknown>
  stageId(id: string): Promise<unknown>
  ownerId(id: string): Promise<unknown>
  campaignId(id: string): Promise<unknown>
  quotationId(id: string): Promise<unknown>
  lostReasonId(id: string): Promise<unknown>
  stageIdValues(id: string): Promise<StageIdValues | undefined>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. Kullanıcının kendisi, kullanıcı listesini görme izni olmasa da seçilebilir. */
async function assertRefs(refs: OpportunityRefs, input: OpportunityInput, before?: OpportunityRow, me?: string | null) {
  const links = [
    { path: 'partnerId', value: input.partnerId, old: before?.partner_id, find: refs.partnerId },
    { path: 'stageId', value: input.stageId, old: before?.stage_id, find: refs.stageId },
    { path: 'ownerId', value: input.ownerId, old: before?.owner_id, find: (id: string) => (id === me ? Promise.resolve(true) : refs.ownerId(id)) },
    { path: 'campaignId', value: input.campaignId, old: before?.campaign_id, find: refs.campaignId },
    { path: 'quotationId', value: input.quotationId, old: before?.quotation_id, find: refs.quotationId },
    { path: 'lostReasonId', value: input.lostReasonId, old: before?.lost_reason_id, find: refs.lostReasonId },
  ]
  const issues: Array<{ path: string; message: string }> = []
  for (const { path, value, old, find } of links) {
    if (!value || value === old) continue
    const found = await find(value).catch((error: unknown) => {
      if (error instanceof NotFoundError) return undefined
      throw error
    })
    if (!found) issues.push({ path, message: __('kayıt bulunamadı') })
  }
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}

const READ_ALL = 'crm.opportunity.read-all'

/**
 * Kayıt kuralı "kendi kayıtları": crm.opportunity.read-all izni olmayan kullanıcı yalnızca kendisinin,
 * yönettiği satış ekibinin ve sahibi atanmamış kayıtları görür; başkasının kaydı yokmuş gibi davranılır (404).
 */
async function opportunityScope(ctx: Pick<HandlerContext, 'principal' | 'can'>, teams: TeamDirectory): Promise<Array<TableFilter<OpportunityRow>>> {
  if (ctx.principal?.kind === 'system' || (await ctx.can(READ_ALL))) return [{}]
  const me = ctx.principal?.userId
  return [{ owner_id: null }, ...(me ? [{ owner_id: { in: [me, ...(await teams.ledBy(me))] } }] : [])]
}
/** Aynı kural, okunmuş kayıtta */
export async function visibleOpportunity(ctx: Pick<HandlerContext, 'principal' | 'can'>, teams: TeamDirectory): Promise<(row: Pick<OpportunityRow, 'owner_id'>) => boolean> {
  const scope = await opportunityScope(ctx, teams)
  return (row) => matchesAny<OpportunityRow>(scope, row)
}

/** Tümünü görme izni olmayan kullanıcı kaydı yalnızca kendine ya da yönettiği ekibe verir; boş bırakırsa yeni kayıt kendisinin olur. */
async function assignOwner<T extends Pick<OpportunityInput, 'ownerId'>>(ctx: HandlerContext, teams: TeamDirectory, input: T, before?: OpportunityRow): Promise<T> {
  const me = ctx.principal?.userId
  if (!me || ctx.principal?.kind === 'system' || input.ownerId === me || (await ctx.can(READ_ALL))) return input
  if (!input.ownerId) return before && !before.owner_id ? input : { ...input, ownerId: me }
  if ((await teams.ledBy(me)).includes(input.ownerId)) return input
  throw new ValidationError(__('Geçersiz girdi'), [{ path: 'ownerId', message: __('kaydı ekibiniz dışında birine vermek için tümünü görme izni gerekir') }])
}

/**
 * Bağlı kayda göre değerler ve zorunluluklar. Bağlantı değişince boş ya da elle değiştirilmemiş alan bağlı
 * kayıttan dolar; bağlı kaydın istediği alanlar boşsa kayıt reddedilir.
 */
async function applyLinks<T extends Pick<OpportunityInput, 'stageId' | 'probability' | 'expectedRevenue' | 'expectedClose'>>(refs: OpportunityRefs, input: T, before?: OpportunityRow): Promise<T> {
  let out = input
  const issues: Array<{ path: string; message: string }> = []
  const missing: string[] = []
  if (out.stageId) {
    const source = await refs.stageIdValues(out.stageId)
    if (source && out.stageId !== before?.stage_id) {
      if (out.probability === undefined || out.probability === before?.probability) out = { ...out, probability: source.probability }
    }
    if (source?.requiresRevenue && out.expectedRevenue === undefined) {
      issues.push({ path: 'expectedRevenue', message: __('"{label}" için zorunlu', { label: source.label }) })
      missing.push(__('Beklenen gelir'))
    }
    if (source?.requiresClose && out.expectedClose === undefined) {
      issues.push({ path: 'expectedClose', message: __('"{label}" için zorunlu', { label: source.label }) })
      missing.push(__('Beklenen kapanış'))
    }
    if (issues.length) throw new ValidationError(__('"{label}" için önce şu alanları doldurun: {missing}.', { label: source?.label, missing: missing.join(', ') }), issues)
  }
  return out
}

/** Geçmişte görünen alan farkı */
export const opportunityChanges = (before: OpportunityRow, after: OpportunityRow) =>
  auditDiff({ ...toOpportunity(before) }, { ...toOpportunity(after) }, ['name', 'partnerId', 'stageId', 'expectedRevenue', 'expectedClose', 'probability', 'ownerId', 'campaignId', 'quotationId', 'lostReasonId', 'lostNote', 'status', 'amountTotal'])

/** Kayıt ve satırları */
async function detail(lines: ScopedTable<OpportunityLineRow>, row: OpportunityRow): Promise<OpportunityDetailDto> {
  const [filled = row] = await withOpportunityTotals(lines, [row])
  return { ...toOpportunity(filled), lines: await findOpportunityLines(lines, row.id) }
}

/** Belge kesinleşmeden önceki denetim: en az bir satır ve domain/opportunity.ts içindeki kurallar. */
function assertComplete(items: Parameters<typeof opportunityProblems>[0]) {
  const problems = opportunityProblems(items)
  if (problems.length) throw new ValidationError(problems.join(' '), [])
}

/** Belge toplamları; hesap kuralı domain/opportunity.ts içindedir. */
const totalColumns = (input: OpportunityDocumentInput) => {
  const totals = opportunityTotals(input.lines)
  return { amount_total: totals.amountTotal }
}

const statusLabel = (id: string) => OpportunityMachine.states.find((st) => st.id === id)?.label ?? id

function assertEditable(row: OpportunityRow) {
  if (!(OpportunityMachine.editable as readonly string[]).includes(row.status))
    throw new ValidationError(__('"{status}" durumundaki kayıt değiştirilemez.', { status: statusLabel(row.status) }), [])
}

/** Silme yalnızca başlangıç durumunda. */
function assertDeletable(row: OpportunityRow) {
  if (row.status !== OpportunityMachine.initial)
    throw new ValidationError(__('Yalnızca "{initial}" durumundaki kayıt silinebilir (şu an: {status}).', { initial: statusLabel(OpportunityMachine.initial), status: statusLabel(row.status) }), [])
}

/** Düğmeden önce dolu olması gereken alanlar: kolon ve ekrandaki adı */
const REQUIRED: Partial<Record<(typeof OpportunityMachine.transitions)[number]['id'], ReadonlyArray<readonly [keyof OpportunityRow, string]>>> = translated({
  'lose': [['lost_reason_id', 'Kayıp nedeni']],
})
/** Düğme için doldurulması gereken alanların adları */
export const missingOpportunityFields = (row: OpportunityRow, id: keyof typeof REQUIRED): string[] =>
  (REQUIRED[id] ?? []).filter(([column]) => row[column] === null || row[column] === '').map(([, label]) => label)
function assertFilled(row: OpportunityRow, id: keyof typeof REQUIRED) {
  const missing = missingOpportunityFields(row, id)
  if (missing.length) throw new ValidationError(__('Önce şu alanları doldurup kaydedin: {missing}.', { missing: missing.join(', ') }), [])
}

export type OpportunityTransitionId = (typeof OpportunityMachine.transitions)[number]['id']

/** Komutun oluşturduğu kaydın kimliği bu kolona yazılır. */
const RESULT_COLUMNS: Readonly<Partial<Record<OpportunityTransitionId, keyof OpportunityRow>>> = {
  'quote': 'quotation_id',
}

/** Düğmenin başka modüllerdeki işi; infrastructure/adapters/opportunity-actions.ts bağlar, aynı transaction'da çalışır. */
export interface OpportunityActions {
  /** Düğmeye bağlı komutu çalıştırır; oluşan kaydın kimliğini döner. */
  run(id: OpportunityTransitionId, record: OpportunityDetailDto): Promise<string | undefined>
}

export interface OpportunityStepDeps {
  readonly table: ScopedTable<OpportunityRow>
  readonly lines: ScopedTable<OpportunityLineRow>
  readonly actions: OpportunityActions
}

/** Durum geçişinin kendisi: düğme ve olay tüketicisi aynı adımı çalıştırır. Kaynak durumu çağıran denetler. */
export async function applyOpportunityStep(
  s: OpportunityStepDeps,
  ctx: HandlerContext,
  before: OpportunityRow,
  id: OpportunityTransitionId,
  options: { readonly version?: number } = {}
): Promise<OpportunityRow> {
  const step = OpportunityMachine.transitions.find((t) => t.id === id)!
  assertFilled(before, id)
  if (step.requireLines) assertComplete(await findOpportunityLines(s.lines, before.id))
  const save = async (values: Partial<OpportunityRow>): Promise<OpportunityRow> => {
    const patch = { ...values, updated_at: ctx.now().toISOString() }
    const version = await s.table.updateVersioned({ id: before.id }, options.version ?? before.version, patch)
    return { ...before, ...patch, version }
  }
  const record = await detail(s.lines, before)
  const created = await s.actions.run(id, record)
  const target = RESULT_COLUMNS[id]
  const closed = step.to === 'won' || step.to === 'lost'
  const after = await save({ status: step.to, closed_on: closed ? localDate(ctx.now()) : null, ...(target && created ? { [target]: created } : {}) })
  await signalOpportunity(ctx, id, toOpportunity(after), toOpportunity(before))
  return after
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  teams: TeamDirectory,
  table: ScopedTable<OpportunityRow>,
  lines: ScopedTable<OpportunityLineRow>,
  actions: OpportunityActions,
  command: CommandHandlerRegistration<{ id: string; version: number }, OpportunityDetailDto>['command'],
  id: (typeof OpportunityMachine.transitions)[number]['id']
): CommandHandlerRegistration<{ id: string; version: number }, OpportunityDetailDto> {
  const step = OpportunityMachine.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: `crm.opportunity.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id: recordId, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleOpportunity(ctx, teams))(before)) throw new NotFoundError(__('Fırsat bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      const after = await applyOpportunityStep({ table, lines, actions }, ctx, before, id, { version: input.version })
      ctx.audit.resource(RESOURCE, before.id, opportunityChanges(before, after))
      return detail(lines, after)
    },
  }
}

export function opportunityQueryHandlers(teams: TeamDirectory, table: ScopedTable<OpportunityRow>, lines: ScopedTable<OpportunityLineRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, OpportunityDto[]> = {
    query: ListOpportunities,
    access: READ,
    async handle(_input, ctx) {
      return (await withOpportunityTotals(lines, (await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleOpportunity(ctx, teams)))).map(toOpportunity)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<OpportunityDto>> = {
    query: PageOpportunities,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await opportunityScope(ctx, teams)], views: { mine: [{ owner_id: ctx.principal?.userId ?? '' }], open: [{ status: { in: openStates(OpportunityMachine) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { number: 'number', name: 'name', partnerId: 'partner_id', stageId: 'stage_id' }
      )
      return { ...found, rows: (await withOpportunityTotals(lines, found.rows)).map(toOpportunity) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, OpportunityDetailDto> = {
    query: GetOpportunity,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleOpportunity(ctx, teams))(row)) throw new NotFoundError(__('Fırsat bulunamadı.'))
      return detail(lines, row)
    },
  }
  return [list, page, get]
}

export function opportunityCommandHandlers(teams: TeamDirectory, table: ScopedTable<OpportunityRow>, lines: ScopedTable<OpportunityLineRow>, refs: OpportunityRefs, lineRefs: OpportunityLineRefs, actions: OpportunityActions) {
  const create: CommandHandlerRegistration<OpportunityDocumentInput, OpportunityDetailDto> = {
    command: CreateOpportunity,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = withCustom({ ...readOpportunityInput(r), lines: readOpportunityLines(input, r) }, input)
      r.done()
      return value
    },
    async handle(given, ctx) {
      const owned = await assignOwner(ctx, teams, given)
      const input = await applyLinks(refs, owned)
      await assertRefs(refs, input, undefined, ctx.principal?.userId)
      await assertOpportunityLineRefs(lineRefs, input.lines)
      const now = ctx.now().toISOString()
      const row: OpportunityRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(OpportunitySequence.code),
        ...columnsOf(input),
        status: OpportunityMachine.initial,
        closed_on: null,
        ...totalColumns(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      await saveOpportunityLines(lines, ctx, row.id, input.lines)
      if (input.custom) await ctx.customFields.set(RESOURCE, row.id, input.custom, { complete: true })
      ctx.audit.resource(RESOURCE, row.id)
      await signalOpportunity(ctx, 'create', toOpportunity(row))
      return detail(lines, row)
    },
  }

  const update: CommandHandlerRegistration<OpportunityDocumentInput & { id: string; version: number }, OpportunityDetailDto> = {
    command: UpdateOpportunity,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = withCustom({ ...readOpportunityInput(r), lines: readOpportunityLines(input, r) }, input)
      r.done()
      return { ...value, id, version }
    },
    async handle(given, ctx) {
      const before = await table.lockForUpdate({ id: given.id })
      if (!before || !(await visibleOpportunity(ctx, teams))(before)) throw new NotFoundError(__('Fırsat bulunamadı.'))
      assertEditable(before)
      const owned = await assignOwner(ctx, teams, given, before)
      const input = await applyLinks(refs, owned, before)
      await assertRefs(refs, input, before, ctx.principal?.userId)
      await assertOpportunityLineRefs(lineRefs, input.lines, await lines.find({ opportunity_id: before.id }))
      const patch = { ...columnsOf(input), ...totalColumns(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      await saveOpportunityLines(lines, ctx, before.id, input.lines)
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      const after: OpportunityRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, opportunityChanges(before, after))
      await signalOpportunity(ctx, 'update', toOpportunity(after), toOpportunity(before))
      return detail(lines, after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteOpportunity,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row || !(await visibleOpportunity(ctx, teams))(row)) throw new NotFoundError(__('Fırsat bulunamadı.'))
      assertDeletable(row)
      try {
        await lines.delete({ opportunity_id: row.id })
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      await ctx.customFields.remove(RESOURCE, row.id)
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  const move: CommandHandlerRegistration<{ id: string; stageId: string }, OpportunityDetailDto> = {
    command: MoveOpportunity,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const stageId = r.text('stageId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) ?? ''
      r.done()
      return { id, stageId }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleOpportunity(ctx, teams))(before)) throw new NotFoundError(__('Fırsat bulunamadı.'))
      assertEditable(before)
      if (before.stage_id === input.stageId) return detail(lines, before)
      if (!(await refs.stageId(input.stageId))) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'stageId', message: __('kayıt bulunamadı') }])
      const next = await applyLinks(refs, { stageId: input.stageId, ...(before.probability !== null ? { probability: before.probability } : {}), ...(before.expected_revenue !== null ? { expectedRevenue: before.expected_revenue } : {}), ...(before.expected_close !== null ? { expectedClose: before.expected_close } : {}) }, before)
      const patch = { stage_id: input.stageId, probability: next.probability ?? null, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, before.version, patch)
      const after: OpportunityRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, opportunityChanges(before, after))
      await signalOpportunity(ctx, 'update', toOpportunity(after), toOpportunity(before))
      return detail(lines, after)
    },
  }

  return [create, update, remove, move, transition(teams, table, lines, actions, QuoteOpportunity, 'quote'), transition(teams, table, lines, actions, WinOpportunity, 'win'), transition(teams, table, lines, actions, LoseOpportunity, 'lose'), transition(teams, table, lines, actions, ReopenOpportunity, 'reopen')]
}
