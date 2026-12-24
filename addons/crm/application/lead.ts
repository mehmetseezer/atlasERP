/**
 * Adaylar: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateLead,
  DeleteLead,
  GetLead,
  ListLeads,
  UpdateLead,
  ContactLead,
  QualifyLead,
  ConvertLead,
  DisqualifyLead,
  LeadMachine,
  type LeadStatus,
  type LeadDto,
  type LeadInput,
} from '../contracts/index.ts'

export type LeadRow = {
  id: string
  company_id: string
  number: string
  title: string
  company_name: string
  contact_name: string
  email: string
  phone: string
  tax_number: string
  tax_office_id: string | null
  source_id: string | null
  campaign_id: string | null
  owner_id: string | null
  score: number | null
  consent_marketing: number
  disqualify_reason: string
  partner_id: string | null
  opportunity_id: string | null
  stage_id: string | null
  status: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'crm.lead.read' } as const
const CREATE = { permission: 'crm.lead.create' } as const
const UPDATE = { permission: 'crm.lead.update' } as const
const DELETE = { permission: 'crm.lead.delete' } as const
const RESOURCE = 'crm.lead'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const LeadSequence = {
  code: RESOURCE,
  pattern: 'AD-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Aday',
} as const


export function toLead(r: LeadRow): LeadDto {
  return {
    id: r.id,
    number: r.number,
    title: r.title,
    companyName: r.company_name,
    contactName: r.contact_name,
    email: r.email,
    phone: r.phone,
    taxNumber: r.tax_number,
    taxOfficeId: r.tax_office_id,
    sourceId: r.source_id,
    campaignId: r.campaign_id,
    ownerId: r.owner_id,
    score: r.score,
    consentMarketing: r.consent_marketing === 1,
    disqualifyReason: r.disqualify_reason,
    partnerId: r.partner_id,
    opportunityId: r.opportunity_id,
    stageId: r.stage_id,
    status: r.status as LeadStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readLeadInput(r: InputReader): LeadInput {
  const title = r.text('title', { required: true, max: 200 }) ?? ''
  const companyName = r.text('companyName', { required: true, max: 200 }) ?? ''
  const contactName = r.text('contactName', { max: 200 }) ?? ''
  const email = r.text('email', { max: 200 }) ?? ''
  const phone = r.text('phone', { max: 200 }) ?? ''
  const taxNumber = r.text('taxNumber', { max: 200 }) ?? ''
  const taxOfficeId = r.text('taxOfficeId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const sourceId = r.text('sourceId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const campaignId = r.text('campaignId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const ownerId = r.text('ownerId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const score = r.int('score', { min: 0 })
  const consentMarketing = r.bool('consentMarketing') ?? false
  const disqualifyReason = r.text('disqualifyReason', { max: 2000 }) ?? ''
  const partnerId = r.text('partnerId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const opportunityId = r.text('opportunityId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const stageId = r.text('stageId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  return {
    title,
    companyName,
    contactName,
    email,
    phone,
    taxNumber,
    ...(taxOfficeId !== undefined ? { taxOfficeId } : {}),
    ...(sourceId !== undefined ? { sourceId } : {}),
    ...(campaignId !== undefined ? { campaignId } : {}),
    ...(ownerId !== undefined ? { ownerId } : {}),
    ...(score !== undefined ? { score } : {}),
    consentMarketing,
    disqualifyReason,
    ...(partnerId !== undefined ? { partnerId } : {}),
    ...(opportunityId !== undefined ? { opportunityId } : {}),
    ...(stageId !== undefined ? { stageId } : {}),
  }
}

const columnsOf = (input: LeadInput) => ({
    title: input.title,
    company_name: input.companyName,
    contact_name: input.contactName ?? '',
    email: input.email ?? '',
    phone: input.phone ?? '',
    tax_number: input.taxNumber ?? '',
    tax_office_id: input.taxOfficeId ?? null,
    source_id: input.sourceId ?? null,
    campaign_id: input.campaignId ?? null,
    owner_id: input.ownerId ?? null,
    score: input.score ?? null,
    consent_marketing: input.consentMarketing ? 1 : 0,
    disqualify_reason: input.disqualifyReason ?? '',
    partner_id: input.partnerId ?? null,
    opportunity_id: input.opportunityId ?? null,
    stage_id: input.stageId ?? null,
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/lead-refs.ts). */
export interface LeadRefs {
  taxOfficeId(id: string): Promise<unknown>
  sourceId(id: string): Promise<unknown>
  campaignId(id: string): Promise<unknown>
  ownerId(id: string): Promise<unknown>
  partnerId(id: string): Promise<unknown>
  opportunityId(id: string): Promise<unknown>
  stageId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: LeadRefs, input: LeadInput, before?: LeadRow) {
  const links = [
    { path: 'taxOfficeId', value: input.taxOfficeId, old: before?.tax_office_id, find: refs.taxOfficeId },
    { path: 'sourceId', value: input.sourceId, old: before?.source_id, find: refs.sourceId },
    { path: 'campaignId', value: input.campaignId, old: before?.campaign_id, find: refs.campaignId },
    { path: 'ownerId', value: input.ownerId, old: before?.owner_id, find: refs.ownerId },
    { path: 'partnerId', value: input.partnerId, old: before?.partner_id, find: refs.partnerId },
    { path: 'opportunityId', value: input.opportunityId, old: before?.opportunity_id, find: refs.opportunityId },
    { path: 'stageId', value: input.stageId, old: before?.stage_id, find: refs.stageId },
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

const statusLabel = (id: string) => LeadMachine.states.find((st) => st.id === id)?.label ?? id

function assertEditable(row: LeadRow) {
  if (!(LeadMachine.editable as readonly string[]).includes(row.status))
    throw new ValidationError(`"${statusLabel(row.status)}" durumundaki kayıt değiştirilemez.`, [])
}

/** Silme yalnızca başlangıç durumunda. */
function assertDeletable(row: LeadRow) {
  if (row.status !== LeadMachine.initial)
    throw new ValidationError(`Yalnızca "${statusLabel(LeadMachine.initial)}" durumundaki kayıt silinebilir (şu an: ${statusLabel(row.status)}).`, [])
}

/** Düğmeden önce dolu olması gereken alanlar: kolon ve ekrandaki adı */
const REQUIRED: Partial<Record<(typeof LeadMachine.transitions)[number]['id'], ReadonlyArray<readonly [keyof LeadRow, string]>>> = {
  'convert': [['partner_id', 'Cari'], ['stage_id', 'Fırsat aşaması']],
  'disqualify': [['disqualify_reason', 'Eleme nedeni']],
}
/** Düğme için doldurulması gereken alanların adları */
export const missingLeadFields = (row: LeadRow, id: keyof typeof REQUIRED): string[] =>
  (REQUIRED[id] ?? []).filter(([column]) => row[column] === null || row[column] === '').map(([, label]) => label)
function assertFilled(row: LeadRow, id: keyof typeof REQUIRED) {
  const missing = missingLeadFields(row, id)
  if (missing.length) throw new ValidationError(`Önce şu alanları doldurup kaydedin: ${missing.join(', ')}.`, [])
}

export type LeadTransitionId = (typeof LeadMachine.transitions)[number]['id']

/** Komutun oluşturduğu kaydın kimliği bu kolona yazılır. */
const RESULT_COLUMNS: Readonly<Partial<Record<LeadTransitionId, keyof LeadRow>>> = {
  'qualify': 'partner_id',
  'convert': 'opportunity_id',
}

/** Düğmenin başka modüllerdeki işi; infrastructure/adapters/lead-actions.ts bağlar, aynı transaction'da çalışır. */
export interface LeadActions {
  /** Düğmeye bağlı komutu çalıştırır; oluşan kaydın kimliğini döner. */
  run(id: LeadTransitionId, record: LeadDto): Promise<string | undefined>
}

export interface LeadStepDeps {
  readonly table: ScopedTable<LeadRow>
  readonly actions: LeadActions
}

/** Durum geçişinin kendisi: düğme ve olay tüketicisi aynı adımı çalıştırır. Kaynak durumu çağıran denetler. */
export async function applyLeadStep(
  s: LeadStepDeps,
  ctx: HandlerContext,
  before: LeadRow,
  id: LeadTransitionId,
  options: { readonly version?: number } = {}
): Promise<LeadRow> {
  const step = LeadMachine.transitions.find((t) => t.id === id)!
  assertFilled(before, id)
  const save = async (values: Partial<LeadRow>): Promise<LeadRow> => {
    const patch = { ...values, updated_at: ctx.now().toISOString() }
    const version = await s.table.updateVersioned({ id: before.id }, options.version ?? before.version, patch)
    return { ...before, ...patch, version }
  }
  const record = toLead(before)
  const created = await s.actions.run(id, record)
  const target = RESULT_COLUMNS[id]
  return save({ status: step.to, ...(target && created ? { [target]: created } : {}) })
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  table: ScopedTable<LeadRow>,
  actions: LeadActions,
  command: CommandHandlerRegistration<{ id: string; version: number }, LeadDto>['command'],
  id: (typeof LeadMachine.transitions)[number]['id']
): CommandHandlerRegistration<{ id: string; version: number }, LeadDto> {
  const step = LeadMachine.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: `crm.lead.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id: recordId, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError('Aday bulunamadı.')
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(`"${step.label}" bu durumda yapılamaz (şu an: ${statusLabel(before.status)}).`, [])
      const after = await applyLeadStep({ table, actions }, ctx, before, id, { version: input.version })
      ctx.audit.resource(RESOURCE, before.id)
      return toLead(after)
    },
  }
}

export function leadQueryHandlers(table: ScopedTable<LeadRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, LeadDto[]> = {
    query: ListLeads,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toLead)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, LeadDto> = {
    query: GetLead,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError('Aday bulunamadı.')
      return toLead(row)
    },
  }
  return [list, get]
}

export function leadCommandHandlers(table: ScopedTable<LeadRow>, refs: LeadRefs, actions: LeadActions) {
  const create: CommandHandlerRegistration<LeadInput, LeadDto> = {
    command: CreateLead,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readLeadInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const now = ctx.now().toISOString()
      const row: LeadRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(LeadSequence.code),
        ...columnsOf(input),
        status: LeadMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toLead(row)
    },
  }

  const update: CommandHandlerRegistration<LeadInput & { id: string; version: number }, LeadDto> = {
    command: UpdateLead,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readLeadInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError('Aday bulunamadı.')
      assertEditable(before)
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toLead({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteLead,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError('Aday bulunamadı.')
      assertDeletable(row)
      try {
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

  return [create, update, remove, transition(table, actions, ContactLead, 'contact'), transition(table, actions, QualifyLead, 'qualify'), transition(table, actions, ConvertLead, 'convert'), transition(table, actions, DisqualifyLead, 'disqualify')]
}
