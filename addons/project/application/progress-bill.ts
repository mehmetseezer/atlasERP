/**
 * Hakedişler: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __, translated, sourceText, numberLocale } from '@atlas/kernel'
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
  CreateProgressBill,
  DeleteProgressBill,
  GetProgressBill,
  ListProgressBills,
  PageProgressBills,
  UpdateProgressBill,
  ApproveProgressBill,
  ReopenProgressBill,
  InvoiceProgressBill,
  ProgressBillMachine,
  type ProgressBillStatus,
  type ProgressBillDto,
  type ProgressBillInput,
} from '../contracts/index.ts'
import { invoiceItem, type Invoicing } from './billing.ts'
import { comparePercent, progressAmounts } from '../domain/progress.ts'
import { isDate } from '../domain/time.ts'
import { openProject } from './item-rules.ts'
import { projectItemScope, visibleItem } from './access.ts'
import type { ProjectAppTables, ProgressBillRow } from './rows.ts'

export type { ProgressBillRow } from './rows.ts'

const READ = { permission: 'project.progress-bill.read' } as const
const CREATE = { permission: 'project.progress-bill.create' } as const
const UPDATE = { permission: 'project.progress-bill.update' } as const
const DELETE = { permission: 'project.progress-bill.delete' } as const
const RESOURCE = 'project.progress-bill'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const ProgressBillSequence = translated({
  code: RESOURCE,
  pattern: 'HAK-{YYYY}-{SEQ:4}',
  reset: 'yearly',
  label: 'Hakediş',
} as const)
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toProgressBill(r: ProgressBillRow): ProgressBillDto {
  return {
    id: r.id,
    number: r.number,
    projectId: r.project_id,
    periodEnd: r.period_end,
    progressPercent: r.progress_percent,
    contractAmount: r.contract_amount,
    cumulativeAmount: r.cumulative_amount,
    previousAmount: r.previous_amount,
    thisAmount: r.this_amount,
    invoiceId: r.invoice_id,
    notes: r.notes,
    status: r.status as ProgressBillStatus,
    approvalRequestId: r.approval_request_id,
    approvalNote: r.approval_note,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readProgressBillInput(r: InputReader): ProgressBillInput {
  const projectId = r.text('projectId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const periodEnd = r.text('periodEnd', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const progressPercent = r.text('progressPercent', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('progressPercent', progressPercent, { min: '0', max: '100' })
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    projectId: projectId as string,
    periodEnd: periodEnd as string,
    progressPercent: progressPercent as string,
    notes,
  }
}

const columnsOf = (input: ProgressBillInput) => ({
    project_id: input.projectId,
    period_end: input.periodEnd,
    progress_percent: input.progressPercent,
    notes: input.notes ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/progress-bill-refs.ts). */
export interface ProgressBillRefs {
  projectId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: ProgressBillRefs, input: ProgressBillInput, before?: ProgressBillRow) {
  const links = [
    { path: 'projectId', value: input.projectId, old: before?.project_id, find: refs.projectId },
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

const OPEN: ReadonlySet<string> = new Set(['draft', 'pending_approval'])

/** Hakediş kuralları (kabul 3): sözleşme bedelli hakediş projesi, tek açık hakediş, artan yüzde. Tutarları döner. */
async function amountsFor(t: ProjectAppTables, ctx: HandlerContext, input: ProgressBillInput, selfId?: string) {
  const issues: Array<{ path: string; message: string }> = []
  const project = await openProject(t, ctx, input.projectId, issues)
  if (!isDate(input.periodEnd)) issues.push({ path: 'periodEnd', message: __('geçerli bir tarih değil') })
  const others = (await t.progressBills.find({ project_id: input.projectId })).filter((b) => b.id !== selfId)
  const open = others.find((b) => OPEN.has(b.status))
  if (open) issues.push({ path: 'projectId', message: __('projenin açık hakedişi var ({number}); önce onu onaylayın', { number: open.number }) })
  const last = others.filter((b) => !OPEN.has(b.status)).sort((a, b) => comparePercent(b.progress_percent, a.progress_percent))[0]
  if (last && comparePercent(input.progressPercent, last.progress_percent) <= 0)
    issues.push({ path: 'progressPercent', message: __('önceki hakedişten (%{progress_percent}) büyük olmalı', { progress_percent: Number(last.progress_percent).toLocaleString(numberLocale()) }) })
  else if (comparePercent(input.progressPercent, '0') <= 0) issues.push({ path: 'progressPercent', message: __('sıfırdan büyük olmalı') })
  if (last && input.periodEnd < last.period_end) issues.push({ path: 'periodEnd', message: __('önceki hakedişin döneminden önce olamaz') })
  if (project && project.billing_type !== 'progress') issues.push({ path: 'projectId', message: __('projenin sözleşme türü "Hakediş" değil') })
  else if (project && !project.contract_amount) issues.push({ path: 'projectId', message: __('projede sözleşme bedeli girilmemiş') })
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
  const contract = project!.contract_amount!
  const amounts = progressAmounts(contract, input.progressPercent, last?.cumulative_amount ?? null, project!.currency_code)
  return { contract_amount: contract, cumulative_amount: amounts.cumulative, previous_amount: amounts.previous, this_amount: amounts.current }
}

/** Geçmişte görünen alan farkı */
export const progressBillChanges = (before: ProgressBillRow, after: ProgressBillRow) =>
  auditDiff({ ...toProgressBill(before) }, { ...toProgressBill(after) }, ['projectId', 'periodEnd', 'progressPercent', 'contractAmount', 'cumulativeAmount', 'previousAmount', 'thisAmount', 'invoiceId', 'notes', 'status'])

const statusLabel = (id: string) => ProgressBillMachine.states.find((st) => st.id === id)?.label ?? id

/** Kayıt yalnızca başlangıç durumundayken düzenlenir ve silinir. */
function assertEditable(row: ProgressBillRow) {
  if (row.status !== ProgressBillMachine.initial)
    throw new ValidationError(
      __('Yalnızca "{initial}" durumundaki kayıt değiştirilebilir (şu an: {status}).', { initial: statusLabel(ProgressBillMachine.initial), status: statusLabel(row.status) }),
      []
    )
}

export type ProgressBillTransitionId = (typeof ProgressBillMachine.transitions)[number]['id']

/** Onaya giden düğmeler ve onay kuralındaki belge türü (Sistem yönetimi › Onay kuralları). */
export const ProgressBillApprovals: Readonly<Partial<Record<ProgressBillTransitionId, string>>> = {
  'approve': 'project.progress-bill-approve',
}

/** Düğmenin başka modüllerdeki işi; infrastructure/adapters/progress-bill-actions.ts bağlar, aynı transaction'da çalışır. */
export interface ProgressBillActions {
  /** Eşleşen onay kuralı varsa talebi açar ve kimliğini döner; yoksa undefined. */
  requestApproval(documentType: string, record: ProgressBillDto, currency: string): Promise<string | undefined>
  cancelApproval(requestId: string, record: ProgressBillDto): Promise<void>
}

export interface ProgressBillStepDeps {
  readonly table: ScopedTable<ProgressBillRow>
  readonly actions: ProgressBillActions
}

/** Durum geçişinin kendisi: düğme ve olay tüketicisi aynı adımı çalıştırır. Kaynak durumu çağıran denetler. */
export async function applyProgressBillStep(
  s: ProgressBillStepDeps,
  ctx: HandlerContext,
  before: ProgressBillRow,
  id: ProgressBillTransitionId,
  options: { readonly version?: number; readonly approved?: boolean; readonly currency?: string; readonly values?: Partial<ProgressBillRow> } = {}
): Promise<ProgressBillRow> {
  const step = ProgressBillMachine.transitions.find((t) => t.id === id)!
  const save = async (values: Partial<ProgressBillRow>): Promise<ProgressBillRow> => {
    const patch = { ...options.values, ...values, updated_at: ctx.now().toISOString() }
    const version = await s.table.updateVersioned({ id: before.id }, options.version ?? before.version, patch)
    return { ...before, ...patch, version }
  }
  const record = toProgressBill({ ...before, ...options.values })
  const documentType = ProgressBillApprovals[id]
  if (!options.approved) {
    if (documentType) {
      const requestId = await s.actions.requestApproval(documentType, record, options.currency ?? '')
      if (requestId) return save({ status: 'pending_approval', approval_request_id: requestId, approval_note: '' })
    } else if (before.approval_request_id) await s.actions.cancelApproval(before.approval_request_id, record)
  }
  return save({ status: step.to, approval_request_id: null, approval_note: '' })
}

/** Adımla birlikte yazılanlar: onayda tutar yeniden hesaplanır, faturada taslağın kimliği tutulur. */
async function valuesFor(t: ProjectAppTables, ctx: HandlerContext, invoicing: Invoicing, row: ProgressBillRow, id: ProgressBillTransitionId): Promise<Partial<ProgressBillRow>> {
  if (id === 'approve') return amountsFor(t, ctx, toProgressBill(row), row.id)
  if (id === 'invoice') {
    const description = sourceText('{number} hakediş, {reverse}, birikimli %{progress_percent}', { number: row.number, reverse: row.period_end.split('-').reverse().join('.'), progress_percent: Number(row.progress_percent).toLocaleString('tr-TR') })
    return { invoice_id: await invoiceItem(t, ctx, invoicing, { type: RESOURCE, id: row.id, version: row.version, projectId: row.project_id, description, amount: row.this_amount }) }
  }
  // Sonraki hakediş bunun birikimli tutarından hesaplandığı için yalnızca sonuncusu geri alınır.
  const others = (await t.progressBills.find({ project_id: row.project_id })).filter((b) => b.id !== row.id)
  if (others.some((b) => OPEN.has(b.status) || comparePercent(b.progress_percent, row.progress_percent) > 0))
    throw new ValidationError(__('Yalnızca projenin son hakedişi taslağa alınır; önce sonrakini silin.'), [])
  return {}
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  t: ProjectAppTables,
  invoicing: Invoicing,
  actions: ProgressBillActions,
  command: CommandHandlerRegistration<{ id: string; version: number }, ProgressBillDto>['command'],
  id: (typeof ProgressBillMachine.transitions)[number]['id']
): CommandHandlerRegistration<{ id: string; version: number }, ProgressBillDto> {
  const step = ProgressBillMachine.transitions.find((x) => x.id === id)!
  const table = t.progressBills
  return {
    command: command,
    access: { permission: `project.progress-bill.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id: recordId, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleItem(ctx, t))(before)) throw new NotFoundError(__('Hakediş bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      const after = await applyProgressBillStep({ table, actions }, ctx, before, id, { version: input.version, currency: (await t.projects.findOne({ id: before.project_id }))!.currency_code, values: await valuesFor(t, ctx, invoicing, before, id) })
      ctx.audit.resource(RESOURCE, before.id, progressBillChanges(before, after))
      return toProgressBill(after)
    },
  }
}

export function progressBillQueryHandlers(t: ProjectAppTables) {
  const table = t.progressBills
  const list: QueryHandlerRegistration<Record<string, never>, ProgressBillDto[]> = {
    query: ListProgressBills,
    access: READ,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleItem(ctx, t)).map(toProgressBill)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<ProgressBillDto>> = {
    query: PageProgressBills,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await projectItemScope<ProgressBillRow>(ctx, t)], views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }], open: [{ status: { in: openStates(ProgressBillMachine) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { number: 'number', projectId: 'project_id' }
      )
      return { ...found, rows: found.rows.map(toProgressBill) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, ProgressBillDto> = {
    query: GetProgressBill,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleItem(ctx, t))(row)) throw new NotFoundError(__('Hakediş bulunamadı.'))
      return toProgressBill(row)
    },
  }
  return [list, page, get]
}

export function progressBillCommandHandlers(t: ProjectAppTables, refs: ProgressBillRefs, actions: ProgressBillActions, invoicing: Invoicing) {
  const table = t.progressBills
  const create: CommandHandlerRegistration<ProgressBillInput, ProgressBillDto> = {
    command: CreateProgressBill,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readProgressBillInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const amounts = await amountsFor(t, ctx, input)
      const now = ctx.now().toISOString()
      const row: ProgressBillRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(ProgressBillSequence.code),
        ...columnsOf(input),
        ...amounts,
        invoice_id: '',
        status: ProgressBillMachine.initial,
        approval_request_id: null,
        approval_note: '',
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toProgressBill(row)
    },
  }

  const update: CommandHandlerRegistration<ProgressBillInput & { id: string; version: number }, ProgressBillDto> = {
    command: UpdateProgressBill,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readProgressBillInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleItem(ctx, t))(before)) throw new NotFoundError(__('Hakediş bulunamadı.'))
      assertEditable(before)
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), ...(await amountsFor(t, ctx, input, before.id)), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: ProgressBillRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, progressBillChanges(before, after))
      return toProgressBill(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteProgressBill,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row || !(await visibleItem(ctx, t))(row)) throw new NotFoundError(__('Hakediş bulunamadı.'))
      assertEditable(row)
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove, transition(t, invoicing, actions, ApproveProgressBill, 'approve'), transition(t, invoicing, actions, ReopenProgressBill, 'reopen'), transition(t, invoicing, actions, InvoiceProgressBill, 'invoice')]
}
