/**
 * Projeler: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  openStates,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateProject,
  DeleteProject,
  GetProject,
  ListProjects,
  UpdateProject,
  StartProject,
  HoldProject,
  CloseProject,
  CancelProject,
  ProjectMachine,
  PageProjects,
  type ProjectStatus,
  type ProjectBillingType,
  type ProjectPrivacy,
  type ProjectCurrencyCode,
  type ProjectDto,
  type ProjectInput,
} from '../contracts/index.ts'
import { signalProject, signalStart } from './project-signals.ts'
import { visibleProject, projectScope } from './access.ts'
import { isDate } from '../domain/time.ts'
import type { ProjectAppTables, ProjectRow } from './rows.ts'

export type { ProjectRow } from './rows.ts'

const READ = { permission: 'project.project.read' } as const
const CREATE = { permission: 'project.project.create' } as const
const UPDATE = { permission: 'project.project.update' } as const
const DELETE = { permission: 'project.project.delete' } as const
const RESOURCE = 'project.project'
const CODE = /^[A-Z0-9_-]+$/
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toProject(r: ProjectRow): ProjectDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    partnerId: r.partner_id,
    billingType: r.billing_type as ProjectBillingType,
    managerUserId: r.manager_user_id,
    privacy: r.privacy as ProjectPrivacy,
    startDate: r.start_date,
    endDate: r.end_date,
    budgetHours: r.budget_hours,
    budgetAmount: r.budget_amount,
    contractAmount: r.contract_amount,
    currencyCode: r.currency_code as ProjectCurrencyCode,
    hourlyRate: r.hourly_rate,
    taxId: r.tax_id,
    description: r.description,
    salesOrderRef: r.sales_order_ref,
    status: r.status as ProjectStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readProjectInput(r: InputReader): ProjectInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const partnerId = r.text('partnerId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const billingType = r.text('billingType', { required: true, pattern: /^(time_material|fixed|progress|internal)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const managerUserId = r.text('managerUserId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const privacy = r.text('privacy', { required: true, pattern: /^(team|company)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const startDate = r.text('startDate', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const endDate = r.text('endDate', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const budgetHours = r.text('budgetHours', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  const budgetAmount = r.text('budgetAmount', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  const contractAmount = r.text('contractAmount', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('contractAmount', contractAmount, { min: '0' })
  const currencyCode = r.text('currencyCode', { required: true, pattern: /^(TRY|USD|EUR|GBP)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const hourlyRate = r.text('hourlyRate', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  const taxId = r.text('taxId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const description = r.text('description', { max: 2000 }) ?? ''
  return {
    code,
    name,
    ...(partnerId !== undefined ? { partnerId } : {}),
    billingType: billingType as ProjectBillingType,
    managerUserId: managerUserId as string,
    privacy: privacy as ProjectPrivacy,
    ...(startDate !== undefined ? { startDate } : {}),
    ...(endDate !== undefined ? { endDate } : {}),
    ...(budgetHours !== undefined ? { budgetHours } : {}),
    ...(budgetAmount !== undefined ? { budgetAmount } : {}),
    ...(contractAmount !== undefined ? { contractAmount } : {}),
    currencyCode: currencyCode as ProjectCurrencyCode,
    ...(hourlyRate !== undefined ? { hourlyRate } : {}),
    ...(taxId !== undefined ? { taxId } : {}),
    description,
  }
}

const columnsOf = (input: ProjectInput) => ({
    code: input.code,
    name: input.name,
    partner_id: input.partnerId ?? null,
    billing_type: input.billingType,
    manager_user_id: input.managerUserId,
    privacy: input.privacy,
    start_date: input.startDate ?? null,
    end_date: input.endDate ?? null,
    budget_hours: input.budgetHours ?? null,
    budget_amount: input.budgetAmount ?? null,
    contract_amount: input.contractAmount ?? null,
    currency_code: input.currencyCode,
    hourly_rate: input.hourlyRate ?? null,
    tax_id: input.taxId ?? null,
    description: input.description ?? '',
})

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends ProjectInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'custom', message: __('alan kodu → değer nesnesi olmalı') }])
  return { ...value, custom: custom as Record<string, unknown> }
}

/** Proje kodu şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<ProjectRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

/** Müşteri, tarih, bütçe ve para birimi kuralları. */
async function assertRules(t: ProjectAppTables, input: ProjectInput, before?: ProjectRow) {
  const issues: Array<{ path: string; message: string }> = []
  if (input.billingType !== 'internal' && !input.partnerId) issues.push({ path: 'partnerId', message: __('iç proje dışında zorunlu') })
  for (const path of ['startDate', 'endDate'] as const) if (input[path] && !isDate(input[path])) issues.push({ path, message: __('geçerli bir tarih değil') })
  if (input.startDate && input.endDate && input.endDate < input.startDate) issues.push({ path: 'endDate', message: __('başlangıçtan önce olamaz') })
  for (const path of ['budgetHours', 'budgetAmount', 'hourlyRate'] as const) if (input[path]?.startsWith('-')) issues.push({ path, message: __('eksi olamaz') })
  if (before && before.currency_code !== input.currencyCode && (await t.timesheets.findOne({ project_id: before.id, status: 'invoiced' })))
    issues.push({ path: 'currencyCode', message: __('faturalanmış zamanı olan projede değişmez') })
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}

/** Kapanan projeye zaman girilemez ve onaylanamaz; önce açık kayıtlar sonuçlandırılır (kural 1). */
async function assertClosable(t: ProjectAppTables, row: ProjectRow) {
  const open = (await t.timesheets.find({ project_id: row.id })).filter((r) => r.status === 'draft' || r.status === 'submitted').length
  if (open) throw new ValidationError(__('Projede onaylanmamış {open} zaman kaydı var; önce onaylayın ya da silin.', { open }), [])
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/project-refs.ts). */
export interface ProjectRefs {
  partnerId(id: string): Promise<unknown>
  managerUserId(id: string): Promise<unknown>
  taxId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. Kullanıcının kendisi, kullanıcı listesini görme izni olmasa da seçilebilir. */
async function assertRefs(refs: ProjectRefs, input: ProjectInput, before?: ProjectRow, me?: string | null) {
  const links = [
    { path: 'partnerId', value: input.partnerId, old: before?.partner_id, find: refs.partnerId },
    { path: 'managerUserId', value: input.managerUserId, old: before?.manager_user_id, find: (id: string) => (id === me ? Promise.resolve(true) : refs.managerUserId(id)) },
    { path: 'taxId', value: input.taxId, old: before?.tax_id, find: refs.taxId },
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

const READ_ALL = 'project.project.read-all'

/** Tümünü görme izni olmayan kullanıcı kaydı yalnızca kendine alır; boş bırakırsa yeni kayıt kendisinin olur. */
async function assignOwner<T extends Pick<ProjectInput, 'managerUserId'>>(ctx: HandlerContext, input: T, before?: ProjectRow): Promise<T> {
  const me = ctx.principal?.userId
  if (!me || ctx.principal?.kind === 'system' || input.managerUserId === me || (await ctx.can(READ_ALL))) return input
  if (!input.managerUserId) return before && !before.manager_user_id ? input : { ...input, managerUserId: me }
  throw new ValidationError(__('Geçersiz girdi'), [{ path: 'managerUserId', message: __('kaydı başkasına vermek için tümünü görme izni gerekir') }])
}

/** Geçmişte görünen alan farkı */
export const projectChanges = (before: ProjectRow, after: ProjectRow) =>
  auditDiff({ ...toProject(before) }, { ...toProject(after) }, ['code', 'name', 'partnerId', 'billingType', 'managerUserId', 'privacy', 'startDate', 'endDate', 'budgetHours', 'budgetAmount', 'contractAmount', 'currencyCode', 'hourlyRate', 'taxId', 'description', 'salesOrderRef', 'status'])

const statusLabel = (id: string) => ProjectMachine.states.find((st) => st.id === id)?.label ?? id

function assertEditable(row: ProjectRow) {
  if (!(ProjectMachine.editable as readonly string[]).includes(row.status))
    throw new ValidationError(__('"{status}" durumundaki kayıt değiştirilemez.', { status: statusLabel(row.status) }), [])
}

/** Silme yalnızca başlangıç durumunda. */
function assertDeletable(row: ProjectRow) {
  if (row.status !== ProjectMachine.initial)
    throw new ValidationError(__('Yalnızca "{initial}" durumundaki kayıt silinebilir (şu an: {status}).', { initial: statusLabel(ProjectMachine.initial), status: statusLabel(row.status) }), [])
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  t: ProjectAppTables,
  command: CommandHandlerRegistration<{ id: string; version: number }, ProjectDto>['command'],
  id: (typeof ProjectMachine.transitions)[number]['id']
): CommandHandlerRegistration<{ id: string; version: number }, ProjectDto> {
  const step = ProjectMachine.transitions.find((t) => t.id === id)!
  const table = t.projects
  return {
    command: command,
    access: { permission: `project.project.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id: recordId, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleProject(ctx, t))(before)) throw new NotFoundError(__('Proje bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      if (id === 'close') await assertClosable(t, before)
      const patch = { status: step.to, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: ProjectRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, projectChanges(before, after))
      await signalProject(ctx, id, toProject(after), toProject(before))
      if (id === 'start' && before.status === ProjectMachine.initial) await signalStart(ctx, toProject(after), (await t.members.find({ project_id: after.id })).map((m) => m.user_id))
      return toProject(after)
    },
  }
}

export function projectQueryHandlers(t: ProjectAppTables) {
  const table = t.projects
  const list: QueryHandlerRegistration<Record<string, never>, ProjectDto[]> = {
    query: ListProjects,
    access: READ,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).filter(await visibleProject(ctx, t)).map(toProject)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<ProjectDto>> = {
    query: PageProjects,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await projectScope(ctx, t)], views: { mine: [{ manager_user_id: ctx.principal?.userId ?? '' }], open: [{ status: { in: openStates(ProjectMachine) } }] }, orderBy: [['code', 'asc']] },
        grid,
        { code: 'code', name: 'name', partnerId: 'partner_id', managerUserId: 'manager_user_id' }
      )
      return { ...found, rows: found.rows.map(toProject) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, ProjectDto> = {
    query: GetProject,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleProject(ctx, t))(row)) throw new NotFoundError(__('Proje bulunamadı.'))
      return toProject(row)
    },
  }
  return [list, page, get]
}

export function projectCommandHandlers(t: ProjectAppTables, refs: ProjectRefs) {
  const table = t.projects
  const create: CommandHandlerRegistration<ProjectInput, ProjectDto> = {
    command: CreateProject,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = withCustom(readProjectInput(r), input)
      r.done()
      return value
    },
    async handle(given, ctx) {
      const input = await assignOwner(ctx, given)
      await assertUnique(table, input.code)
      await assertRules(t, input)
      await assertRefs(refs, input, undefined, ctx.principal?.userId)
      const now = ctx.now().toISOString()
      const row: ProjectRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        sales_order_ref: '',
        status: ProjectMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      if (input.custom) await ctx.customFields.set(RESOURCE, row.id, input.custom, { complete: true })
      ctx.audit.resource(RESOURCE, row.id)
      await signalProject(ctx, 'create', toProject(row))
      return toProject(row)
    },
  }

  const update: CommandHandlerRegistration<ProjectInput & { id: string; version: number }, ProjectDto> = {
    command: UpdateProject,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = withCustom(readProjectInput(r), input)
      r.done()
      return { ...value, id, version }
    },
    async handle(given, ctx) {
      const before = await table.lockForUpdate({ id: given.id })
      if (!before || !(await visibleProject(ctx, t))(before)) throw new NotFoundError(__('Proje bulunamadı.'))
      assertEditable(before)
      const input = await assignOwner(ctx, given, before)
      await assertUnique(table, input.code, before.id)
      await assertRules(t, input, before)
      await assertRefs(refs, input, before, ctx.principal?.userId)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      const after: ProjectRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, projectChanges(before, after))
      await signalProject(ctx, 'update', toProject(after), toProject(before))
      return toProject(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteProject,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row || !(await visibleProject(ctx, t))(row)) throw new NotFoundError(__('Proje bulunamadı.'))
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

  return [create, update, remove, transition(t, StartProject, 'start'), transition(t, HoldProject, 'hold'), transition(t, CloseProject, 'close'), transition(t, CancelProject, 'cancel')]
}
