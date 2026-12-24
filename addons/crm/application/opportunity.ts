/**
 * Fırsatlar: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError } from '@atlas/kernel'
import {
  ID,
  InputReader,
  type CommandHandlerRegistration,
  type HandlerContext,
  type QueryHandlerRegistration,
  type ScopedTable,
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
export const OpportunitySequence = {
  code: RESOURCE,
  pattern: 'FR-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Fırsat',
} as const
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
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readOpportunityInput(r: InputReader): OpportunityInput {
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const partnerId = r.text('partnerId', { required: true, pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const stageId = r.text('stageId', { required: true, pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const expectedRevenue = r.text('expectedRevenue', { max: 20, pattern: DECIMAL, patternMessage: 'en çok 4 ondalıklı sayı' })?.replace(',', '.') || undefined
  const expectedClose = r.text('expectedClose', { max: 10, pattern: DATE, patternMessage: 'YYYY-AA-GG biçiminde tarih' }) || undefined
  const probability = r.int('probability', { min: 0 })
  const ownerId = r.text('ownerId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const campaignId = r.text('campaignId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const quotationId = r.text('quotationId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const lostReasonId = r.text('lostReasonId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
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

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/opportunity-refs.ts). */
export interface OpportunityRefs {
  partnerId(id: string): Promise<unknown>
  stageId(id: string): Promise<unknown>
  ownerId(id: string): Promise<unknown>
  campaignId(id: string): Promise<unknown>
  quotationId(id: string): Promise<unknown>
  lostReasonId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: OpportunityRefs, input: OpportunityInput, before?: OpportunityRow) {
  const links = [
    { path: 'partnerId', value: input.partnerId, old: before?.partner_id, find: refs.partnerId },
    { path: 'stageId', value: input.stageId, old: before?.stage_id, find: refs.stageId },
    { path: 'ownerId', value: input.ownerId, old: before?.owner_id, find: refs.ownerId },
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
    if (!found) issues.push({ path, message: 'kayıt bulunamadı' })
  }
  if (issues.length) throw new ValidationError('Geçersiz girdi', issues)
}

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
    throw new ValidationError(`"${statusLabel(row.status)}" durumundaki kayıt değiştirilemez.`, [])
}

/** Silme yalnızca başlangıç durumunda. */
function assertDeletable(row: OpportunityRow) {
  if (row.status !== OpportunityMachine.initial)
    throw new ValidationError(`Yalnızca "${statusLabel(OpportunityMachine.initial)}" durumundaki kayıt silinebilir (şu an: ${statusLabel(row.status)}).`, [])
}

/** Düğmeden önce dolu olması gereken alanlar: kolon ve ekrandaki adı */
const REQUIRED: Partial<Record<(typeof OpportunityMachine.transitions)[number]['id'], ReadonlyArray<readonly [keyof OpportunityRow, string]>>> = {
  'lose': [['lost_reason_id', 'Kayıp nedeni']],
}
/** Düğme için doldurulması gereken alanların adları */
export const missingOpportunityFields = (row: OpportunityRow, id: keyof typeof REQUIRED): string[] =>
  (REQUIRED[id] ?? []).filter(([column]) => row[column] === null || row[column] === '').map(([, label]) => label)
function assertFilled(row: OpportunityRow, id: keyof typeof REQUIRED) {
  const missing = missingOpportunityFields(row, id)
  if (missing.length) throw new ValidationError(`Önce şu alanları doldurup kaydedin: ${missing.join(', ')}.`, [])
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
  return save({ status: step.to, ...(target && created ? { [target]: created } : {}) })
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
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
      if (!before) throw new NotFoundError('Fırsat bulunamadı.')
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(`"${step.label}" bu durumda yapılamaz (şu an: ${statusLabel(before.status)}).`, [])
      const after = await applyOpportunityStep({ table, lines, actions }, ctx, before, id, { version: input.version })
      ctx.audit.resource(RESOURCE, before.id)
      return detail(lines, after)
    },
  }
}

export function opportunityQueryHandlers(table: ScopedTable<OpportunityRow>, lines: ScopedTable<OpportunityLineRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, OpportunityDto[]> = {
    query: ListOpportunities,
    access: READ,
    async handle() {
      return (await withOpportunityTotals(lines, await table.find({}, { orderBy: [['created_at', 'desc']] }))).map(toOpportunity)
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
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError('Fırsat bulunamadı.')
      return detail(lines, row)
    },
  }
  return [list, get]
}

export function opportunityCommandHandlers(table: ScopedTable<OpportunityRow>, lines: ScopedTable<OpportunityLineRow>, refs: OpportunityRefs, lineRefs: OpportunityLineRefs, actions: OpportunityActions) {
  const create: CommandHandlerRegistration<OpportunityDocumentInput, OpportunityDetailDto> = {
    command: CreateOpportunity,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = { ...readOpportunityInput(r), lines: readOpportunityLines(input, r) }
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      await assertOpportunityLineRefs(lineRefs, input.lines)
      const now = ctx.now().toISOString()
      const row: OpportunityRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(OpportunitySequence.code),
        ...columnsOf(input),
        status: OpportunityMachine.initial,
        ...totalColumns(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      await saveOpportunityLines(lines, ctx, row.id, input.lines)
      ctx.audit.resource(RESOURCE, row.id)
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
      const value = { ...readOpportunityInput(r), lines: readOpportunityLines(input, r) }
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError('Fırsat bulunamadı.')
      assertEditable(before)
      await assertRefs(refs, input, before)
      await assertOpportunityLineRefs(lineRefs, input.lines, await lines.find({ opportunity_id: before.id }))
      const patch = { ...columnsOf(input), ...totalColumns(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      await saveOpportunityLines(lines, ctx, before.id, input.lines)
      ctx.audit.resource(RESOURCE, before.id)
      return detail(lines, { ...before, ...patch, version })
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
      if (!row) throw new NotFoundError('Fırsat bulunamadı.')
      assertDeletable(row)
      try {
        await lines.delete({ opportunity_id: row.id })
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.', { cause: error })
        throw error
      }
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove, transition(table, lines, actions, QuoteOpportunity, 'quote'), transition(table, lines, actions, WinOpportunity, 'win'), transition(table, lines, actions, LoseOpportunity, 'lose'), transition(table, lines, actions, ReopenOpportunity, 'reopen')]
}
