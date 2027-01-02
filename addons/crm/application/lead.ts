/**
 * Adaylar: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __, translated } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  matchesAny,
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
  PageLeads,
  type LeadStatus,
  type LeadIndustry,
  type LeadCompanySize,
  type LeadDto,
  type LeadInput,
} from '../contracts/index.ts'
import { signalLead } from './lead-signals.ts'
import type { LeadScorer } from './lead-scorer.ts'
import type { TeamDirectory } from './team-directory.ts'

export type LeadRow = {
  id: string
  company_id: string
  number: string
  title: string
  company_name: string
  contact_name: string
  email: string
  phone: string
  industry: string | null
  company_size: string | null
  message: string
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
export const LeadSequence = translated({
  code: RESOURCE,
  pattern: 'AD-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Aday',
} as const)


export function toLead(r: LeadRow): LeadDto {
  return {
    id: r.id,
    number: r.number,
    title: r.title,
    companyName: r.company_name,
    contactName: r.contact_name,
    email: r.email,
    phone: r.phone,
    industry: r.industry as LeadIndustry | null,
    companySize: r.company_size as LeadCompanySize | null,
    message: r.message,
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
  const industry = r.text('industry', { pattern: /^(manufacturing|trade|food|construction|logistics|technology|health|tourism|public|services|other)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const companySize = r.text('companySize', { pattern: /^(micro|small|medium|large)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const message = r.text('message', { max: 2000 }) ?? ''
  const taxNumber = r.text('taxNumber', { max: 200 }) ?? ''
  const taxOfficeId = r.text('taxOfficeId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const sourceId = r.text('sourceId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const campaignId = r.text('campaignId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const ownerId = r.text('ownerId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const score = r.int('score', { min: 0 })
  const consentMarketing = r.bool('consentMarketing') ?? false
  const disqualifyReason = r.text('disqualifyReason', { max: 2000 }) ?? ''
  const partnerId = r.text('partnerId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const opportunityId = r.text('opportunityId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const stageId = r.text('stageId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  return {
    title,
    companyName,
    contactName,
    email,
    phone,
    ...(industry !== undefined ? { industry: industry as LeadIndustry } : {}),
    ...(companySize !== undefined ? { companySize: companySize as LeadCompanySize } : {}),
    message,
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
    industry: input.industry ?? null,
    company_size: input.companySize ?? null,
    message: input.message ?? '',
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

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends LeadInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'custom', message: __('alan kodu → değer nesnesi olmalı') }])
  return { ...value, custom: custom as Record<string, unknown> }
}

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

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. Kullanıcının kendisi, kullanıcı listesini görme izni olmasa da seçilebilir. */
async function assertRefs(refs: LeadRefs, input: LeadInput, before?: LeadRow, me?: string | null) {
  const links = [
    { path: 'taxOfficeId', value: input.taxOfficeId, old: before?.tax_office_id, find: refs.taxOfficeId },
    { path: 'sourceId', value: input.sourceId, old: before?.source_id, find: refs.sourceId },
    { path: 'campaignId', value: input.campaignId, old: before?.campaign_id, find: refs.campaignId },
    { path: 'ownerId', value: input.ownerId, old: before?.owner_id, find: (id: string) => (id === me ? Promise.resolve(true) : refs.ownerId(id)) },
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
    if (!found) issues.push({ path, message: __('kayıt bulunamadı') })
  }
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}

const READ_ALL = 'crm.lead.read-all'

/**
 * Kayıt kuralı "kendi kayıtları": crm.lead.read-all izni olmayan kullanıcı yalnızca kendisinin,
 * yönettiği satış ekibinin ve sahibi atanmamış kayıtları görür; başkasının kaydı yokmuş gibi davranılır (404).
 */
async function leadScope(ctx: Pick<HandlerContext, 'principal' | 'can'>, teams: TeamDirectory): Promise<Array<TableFilter<LeadRow>>> {
  if (ctx.principal?.kind === 'system' || (await ctx.can(READ_ALL))) return [{}]
  const me = ctx.principal?.userId
  return [{ owner_id: null }, ...(me ? [{ owner_id: { in: [me, ...(await teams.ledBy(me))] } }] : [])]
}
/** Aynı kural, okunmuş kayıtta */
export async function visibleLead(ctx: Pick<HandlerContext, 'principal' | 'can'>, teams: TeamDirectory): Promise<(row: Pick<LeadRow, 'owner_id'>) => boolean> {
  const scope = await leadScope(ctx, teams)
  return (row) => matchesAny<LeadRow>(scope, row)
}

/** Tümünü görme izni olmayan kullanıcı kaydı yalnızca kendine ya da yönettiği ekibe verir; boş bırakırsa yeni kayıt kendisinin olur. */
async function assignOwner<T extends Pick<LeadInput, 'ownerId'>>(ctx: HandlerContext, teams: TeamDirectory, input: T, before?: LeadRow): Promise<T> {
  const me = ctx.principal?.userId
  if (!me || ctx.principal?.kind === 'system' || input.ownerId === me || (await ctx.can(READ_ALL))) return input
  if (!input.ownerId) return before && !before.owner_id ? input : { ...input, ownerId: me }
  if ((await teams.ledBy(me)).includes(input.ownerId)) return input
  throw new ValidationError(__('Geçersiz girdi'), [{ path: 'ownerId', message: __('kaydı ekibiniz dışında birine vermek için tümünü görme izni gerekir') }])
}

/** Geçmişte görünen alan farkı */
export const leadChanges = (before: LeadRow, after: LeadRow) =>
  auditDiff({ ...toLead(before) }, { ...toLead(after) }, ['title', 'companyName', 'contactName', 'email', 'phone', 'industry', 'companySize', 'message', 'taxNumber', 'taxOfficeId', 'sourceId', 'campaignId', 'ownerId', 'score', 'consentMarketing', 'disqualifyReason', 'partnerId', 'opportunityId', 'stageId', 'status'])

const statusLabel = (id: string) => LeadMachine.states.find((st) => st.id === id)?.label ?? id

function assertEditable(row: LeadRow) {
  if (!(LeadMachine.editable as readonly string[]).includes(row.status))
    throw new ValidationError(__('"{status}" durumundaki kayıt değiştirilemez.', { status: statusLabel(row.status) }), [])
}

/** Silme yalnızca başlangıç durumunda. */
function assertDeletable(row: LeadRow) {
  if (row.status !== LeadMachine.initial)
    throw new ValidationError(__('Yalnızca "{initial}" durumundaki kayıt silinebilir (şu an: {status}).', { initial: statusLabel(LeadMachine.initial), status: statusLabel(row.status) }), [])
}

/** Düğmeden önce dolu olması gereken alanlar: kolon ve ekrandaki adı */
const REQUIRED: Partial<Record<(typeof LeadMachine.transitions)[number]['id'], ReadonlyArray<readonly [keyof LeadRow, string]>>> = translated({
  'convert': [['partner_id', 'Cari'], ['stage_id', 'Fırsat aşaması']],
  'disqualify': [['disqualify_reason', 'Eleme nedeni']],
})
/** Düğme için doldurulması gereken alanların adları */
export const missingLeadFields = (row: LeadRow, id: keyof typeof REQUIRED): string[] =>
  (REQUIRED[id] ?? []).filter(([column]) => row[column] === null || row[column] === '').map(([, label]) => label)
function assertFilled(row: LeadRow, id: keyof typeof REQUIRED) {
  const missing = missingLeadFields(row, id)
  if (missing.length) throw new ValidationError(__('Önce şu alanları doldurup kaydedin: {missing}.', { missing: missing.join(', ') }), [])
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
  const after = await save({ status: step.to, ...(target && created ? { [target]: created } : {}) })
  await signalLead(ctx, id, toLead(after), toLead(before))
  return after
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  teams: TeamDirectory,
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
      if (!before || !(await visibleLead(ctx, teams))(before)) throw new NotFoundError(__('Aday bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      const after = await applyLeadStep({ table, actions }, ctx, before, id, { version: input.version })
      ctx.audit.resource(RESOURCE, before.id, leadChanges(before, after))
      return toLead(after)
    },
  }
}

export function leadQueryHandlers(teams: TeamDirectory, table: ScopedTable<LeadRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, LeadDto[]> = {
    query: ListLeads,
    access: READ,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleLead(ctx, teams)).map(toLead)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<LeadDto>> = {
    query: PageLeads,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await leadScope(ctx, teams)], views: { mine: [{ owner_id: ctx.principal?.userId ?? '' }], open: [{ status: { in: openStates(LeadMachine) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { number: 'number', title: 'title', companyName: 'company_name', contactName: 'contact_name', email: 'email', phone: 'phone' }
      )
      return { ...found, rows: found.rows.map(toLead) }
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
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleLead(ctx, teams))(row)) throw new NotFoundError(__('Aday bulunamadı.'))
      return toLead(row)
    },
  }
  return [list, page, get]
}

/** Yeni adayı yazar; aday açan her komut buradan geçer. `quiet`: sahibine bildirim gitmez (toplu aktarma kendi özetini gönderir). */
export const leadOpener =
  (table: ScopedTable<LeadRow>, refs: LeadRefs, scorer: LeadScorer) =>
  async (ctx: HandlerContext, input: LeadInput, options: { readonly quiet?: boolean } = {}): Promise<LeadRow> => {
    await assertRefs(refs, input, undefined, ctx.principal?.userId)
    const now = ctx.now().toISOString()
    let row: LeadRow = {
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
    if (input.custom) await ctx.customFields.set(RESOURCE, row.id, input.custom, { complete: true })
    row = await scorer.refresh(ctx, row)
    await signalLead(ctx, 'create', toLead(row), undefined, options)
    return row
  }

export function leadCommandHandlers(teams: TeamDirectory, table: ScopedTable<LeadRow>, refs: LeadRefs, actions: LeadActions, scorer: LeadScorer) {
  const open = leadOpener(table, refs, scorer)
  const create: CommandHandlerRegistration<LeadInput, LeadDto> = {
    command: CreateLead,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = withCustom(readLeadInput(r), input)
      r.done()
      return value
    },
    async handle(given, ctx) {
      const row = await open(ctx, await assignOwner(ctx, teams, given))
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
      const value = withCustom(readLeadInput(r), input)
      r.done()
      return { ...value, id, version }
    },
    async handle(given, ctx) {
      const before = await table.lockForUpdate({ id: given.id })
      if (!before || !(await visibleLead(ctx, teams))(before)) throw new NotFoundError(__('Aday bulunamadı.'))
      assertEditable(before)
      const input = await assignOwner(ctx, teams, given, before)
      await assertRefs(refs, input, before, ctx.principal?.userId)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      const after = await scorer.refresh(ctx, { ...before, ...patch, version })
      ctx.audit.resource(RESOURCE, after.id, leadChanges(before, after))
      await signalLead(ctx, 'update', toLead(after), toLead(before))
      return toLead(after)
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
      if (!row || !(await visibleLead(ctx, teams))(row)) throw new NotFoundError(__('Aday bulunamadı.'))
      assertDeletable(row)
      try {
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

  return [create, update, remove, transition(teams, table, actions, ContactLead, 'contact'), transition(teams, table, actions, QualifyLead, 'qualify'), transition(teams, table, actions, ConvertLead, 'convert'), transition(teams, table, actions, DisqualifyLead, 'disqualify')]
}
