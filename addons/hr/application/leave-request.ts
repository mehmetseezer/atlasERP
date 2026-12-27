/**
 * İzin talepleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __, translated, sourceText } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  localDate,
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
  CreateLeaveRequest,
  DeleteLeaveRequest,
  GetLeaveRequest,
  ListLeaveRequests,
  UpdateLeaveRequest,
  SubmitLeaveRequest,
  ApproveLeaveRequest,
  RejectLeaveRequest,
  CancelLeaveRequest,
  ShortenLeaveRequest,
  LeaveRequestMachine,
  PageLeaveRequests,
  type LeaveRequestStatus,
  type LeaveRequestDto,
  type LeaveRequestInput,
} from '../contracts/index.ts'
import { assertRequestable, planLeave } from './leave.ts'
import { canDecide, managerOf, visibleLeaveRequest, leaveRequestScope } from './people.ts'
import type { LeaveRequestRow, LeaveTables, PeopleTables } from './rows.ts'
import { announceLeave, signalLeaveRequest } from './leave-request-signals.ts'

export type { LeaveRequestRow } from './rows.ts'

const READ = { permission: 'hr.leave-request.read' } as const
const CREATE = { permission: 'hr.leave-request.create' } as const
const UPDATE = { permission: 'hr.leave-request.update' } as const
const DELETE = { permission: 'hr.leave-request.delete' } as const
const RESOURCE = 'hr.leave-request'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const LeaveRequestSequence = translated({
  code: RESOURCE,
  pattern: 'IZ-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'İzin talebi',
} as const)
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toLeaveRequest(r: LeaveRequestRow): LeaveRequestDto {
  return {
    id: r.id,
    number: r.number,
    employeeId: r.employee_id,
    typeId: r.type_id,
    startDate: r.start_date,
    endDate: r.end_date,
    halfDay: r.half_day === 1,
    days: r.days,
    documentNo: r.document_no,
    reason: r.reason,
    approverUserId: r.approver_user_id,
    rejectReason: r.reject_reason,
    status: r.status as LeaveRequestStatus,
    approvalRequestId: r.approval_request_id,
    approvalNote: r.approval_note,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readLeaveRequestInput(r: InputReader): LeaveRequestInput {
  const employeeId = r.text('employeeId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const typeId = r.text('typeId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const startDate = r.text('startDate', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const endDate = r.text('endDate', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const halfDay = r.bool('halfDay') ?? false
  const documentNo = r.text('documentNo', { max: 200 }) ?? ''
  const reason = r.text('reason', { max: 2000 }) ?? ''
  return {
    employeeId: employeeId as string,
    typeId: typeId as string,
    startDate: startDate as string,
    endDate: endDate as string,
    halfDay,
    documentNo,
    reason,
  }
}

const columnsOf = (input: LeaveRequestInput) => ({
    employee_id: input.employeeId,
    type_id: input.typeId,
    start_date: input.startDate,
    end_date: input.endDate,
    half_day: input.halfDay ? 1 : 0,
    document_no: input.documentNo ?? '',
    reason: input.reason ?? '',
})

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends LeaveRequestInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'custom', message: __('alan kodu → değer nesnesi olmalı') }])
  return { ...value, custom: custom as Record<string, unknown> }
}

/** İzin türü kaydından okunan değerler */
export interface TypeIdValues {
  readonly label: string
  readonly requiresDocument: boolean
}
/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/leave-request-refs.ts). */
export interface LeaveRequestRefs {
  employeeId(id: string): Promise<unknown>
  typeId(id: string): Promise<unknown>
  typeIdValues(id: string): Promise<TypeIdValues | undefined>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: LeaveRequestRefs, input: LeaveRequestInput, before?: LeaveRequestRow) {
  const links = [
    { path: 'employeeId', value: input.employeeId, old: before?.employee_id, find: refs.employeeId },
    { path: 'typeId', value: input.typeId, old: before?.type_id, find: refs.typeId },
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

/**
 * Bağlı kaydın istediği alanlar boşsa kayıt reddedilir.
 */
async function applyLinks<T extends Pick<LeaveRequestInput, 'typeId' | 'documentNo'>>(refs: LeaveRequestRefs, input: T): Promise<T> {
  const out = input
  const issues: Array<{ path: string; message: string }> = []
  const missing: string[] = []
  if (out.typeId) {
    const source = await refs.typeIdValues(out.typeId)
    if (source?.requiresDocument && !out.documentNo) {
      issues.push({ path: 'documentNo', message: __('"{label}" için zorunlu', { label: source.label }) })
      missing.push(__('Rapor ya da belge no'))
    }
    if (issues.length) throw new ValidationError(__('"{label}" için önce şu alanları doldurun: {missing}.', { label: source?.label, missing: missing.join(', ') }), issues)
  }
  return out
}

/** Geçmişte görünen alan farkı */
export const leaveRequestChanges = (before: LeaveRequestRow, after: LeaveRequestRow) =>
  auditDiff({ ...toLeaveRequest(before) }, { ...toLeaveRequest(after) }, ['employeeId', 'typeId', 'startDate', 'endDate', 'halfDay', 'days', 'documentNo', 'reason', 'approverUserId', 'rejectReason', 'status'])

const statusLabel = (id: string) => LeaveRequestMachine.states.find((st) => st.id === id)?.label ?? id

/** Kayıt yalnızca başlangıç durumundayken düzenlenir ve silinir. */
function assertEditable(row: LeaveRequestRow) {
  if (row.status !== LeaveRequestMachine.initial)
    throw new ValidationError(
      __('Yalnızca "{initial}" durumundaki kayıt değiştirilebilir (şu an: {status}).', { initial: statusLabel(LeaveRequestMachine.initial), status: statusLabel(row.status) }),
      []
    )
}

export type LeaveRequestTransitionId = (typeof LeaveRequestMachine.transitions)[number]['id']

/** Onaya giden düğmeler ve onay kuralındaki belge türü (Sistem yönetimi › Onay kuralları). */
export const LeaveRequestApprovals: Readonly<Partial<Record<LeaveRequestTransitionId, string>>> = {
  'approve': 'hr.leave-request-approve',
}

/** Düğmenin başka modüllerdeki işi; infrastructure/adapters/leave-request-actions.ts bağlar, aynı transaction'da çalışır. */
export interface LeaveRequestActions {
  /** Eşleşen onay kuralı varsa talebi açar ve kimliğini döner; yoksa undefined. */
  requestApproval(documentType: string, record: LeaveRequestDto): Promise<string | undefined>
  cancelApproval(requestId: string, record: LeaveRequestDto): Promise<void>
}

export interface LeaveRequestStepDeps {
  readonly t: LeaveTables
  readonly actions: LeaveRequestActions
}

/** Durum geçişinin kendisi: düğme ve olay tüketicisi aynı adımı çalıştırır. Kaynak durumu çağıran denetler. */
export async function applyLeaveRequestStep(
  s: LeaveRequestStepDeps,
  ctx: HandlerContext,
  before: LeaveRequestRow,
  id: LeaveRequestTransitionId,
  options: { readonly version?: number; readonly approved?: boolean; readonly values?: Partial<LeaveRequestRow> } = {}
): Promise<LeaveRequestRow> {
  const step = LeaveRequestMachine.transitions.find((t) => t.id === id)!
  const save = async (values: Partial<LeaveRequestRow>): Promise<LeaveRequestRow> => {
    const patch = { ...values, updated_at: ctx.now().toISOString() }
    const version = await s.t.leaveRequests.updateVersioned({ id: before.id }, options.version ?? before.version, patch)
    return { ...before, ...patch, version }
  }
  if (id === 'submit' || (id === 'approve' && !options.approved)) await assertRequestable(s.t, before)
  const record = toLeaveRequest(before)
  const documentType = LeaveRequestApprovals[id]
  if (!options.approved) {
    if (documentType) {
      const requestId = await s.actions.requestApproval(documentType, record)
      if (requestId) return save({ status: 'pending_approval', approval_request_id: requestId, approval_note: '' })
    } else if (before.approval_request_id) await s.actions.cancelApproval(before.approval_request_id, record)
  }
  const after = await save({ status: step.to, approval_request_id: null, approval_note: '', ...options.values })
  await signalLeaveRequest(ctx, id, toLeaveRequest(after), toLeaveRequest(before))
  await announceLeave(s.t, ctx, id, after, before)
  return after
}

interface StepInput {
  readonly id: string
  readonly version: number
  /** Yalnızca rette */
  readonly rejectReason?: string
}

const DECIDERS = sourceText('Bunu personelin yöneticisi ya da insan kaynakları yapar; kişi kendi izni için yapamaz.')

/** Düğmenin iş kuralı ve durumla birlikte yazdığı alanlar. */
async function stepValues(t: LeaveTables, ctx: HandlerContext, row: LeaveRequestRow, id: LeaveRequestTransitionId, input: StepInput): Promise<Partial<LeaveRequestRow>> {
  const employee = await t.employees.findOne({ id: row.employee_id })
  if (id === 'submit') {
    // Onaya giderken gün yeniden hesaplanır: taslaktan sonra tatil ya da ayar değişmiş olabilir.
    const total = await planLeave(t, row)
    if (total !== row.days) throw new ValidationError(__('İzin günü {days} yerine {total} oldu; talebi kaydedip yeniden gönderin.', { days: row.days ?? '0', total }), [])
    return { approver_user_id: (employee && (await managerOf(t, employee))?.user_id) ?? null }
  }
  if (id === 'approve' || id === 'reject') {
    if (!(await canDecide(ctx, row, employee))) throw new ValidationError(__(DECIDERS), [])
    return id === 'reject' ? { reject_reason: input.rejectReason ?? '' } : {}
  }
  if (row.status === 'approved' && row.start_date <= localDate(ctx.now()))
    throw new ValidationError(__('Başlamış izin iptal edilemez; erken dönüş için izni kısaltın.'), [])
  return {}
}

/** Erken dönüş: onaylı iznin bitişi öne alınır. */
function shorten(t: LeaveTables): CommandHandlerRegistration<{ id: string; version: number; endDate: string }, LeaveRequestDto> {
  return {
    command: ShortenLeaveRequest,
    access: { permission: 'hr.leave-request.cancel' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const endDate = r.text('endDate', { required: true, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) ?? ''
      r.done()
      return { id, version, endDate }
    },
    async handle(input, ctx) {
      const before = await t.leaveRequests.lockForUpdate({ id: input.id })
      if (!before || !(await visibleLeaveRequest(ctx, t))(before)) throw new NotFoundError(__('İzin talebi bulunamadı.'))
      if (before.status !== 'approved') throw new ValidationError(__('Yalnızca onaylı izin kısaltılır.'), [])
      if (input.endDate < before.start_date || input.endDate >= before.end_date)
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'endDate', message: __('başlangıçtan önce ya da bugünkü bitişten sonra olamaz; iznin tamamı için iptal edin') }])
      // Kullanılmış izni bakiyeye geri çevirdiği için kişi kendi iznini kısaltamaz.
      if (!(await canDecide(ctx, before, await t.employees.findOne({ id: before.employee_id })))) throw new ValidationError(__(DECIDERS), [])
      const patch = { end_date: input.endDate, days: await planLeave(t, { ...before, end_date: input.endDate }), updated_at: ctx.now().toISOString() }
      const version = await t.leaveRequests.updateVersioned({ id: before.id }, input.version, patch)
      const after: LeaveRequestRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, before.id, leaveRequestChanges(before, after))
      await announceLeave(t, ctx, 'shorten', after, before)
      return toLeaveRequest(after)
    },
  }
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  t: LeaveTables,
  actions: LeaveRequestActions,
  command: CommandHandlerRegistration<StepInput, LeaveRequestDto>['command'],
  id: LeaveRequestTransitionId
): CommandHandlerRegistration<StepInput, LeaveRequestDto> {
  const table = t.leaveRequests
  const step = LeaveRequestMachine.transitions.find((x) => x.id === id)!
  return {
    command: command,
    access: { permission: `hr.leave-request.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const rejectReason = id === 'reject' ? (r.text('rejectReason', { required: true, max: 200 }) ?? '') : undefined
      r.done()
      return { id: recordId, version, ...(rejectReason !== undefined ? { rejectReason } : {}) }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleLeaveRequest(ctx, t))(before)) throw new NotFoundError(__('İzin talebi bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      const values = await stepValues(t, ctx, before, id, input)
      const after = await applyLeaveRequestStep({ t, actions }, ctx, before, id, { version: input.version, values })
      ctx.audit.resource(RESOURCE, before.id, leaveRequestChanges(before, after))
      return toLeaveRequest(after)
    },
  }
}

export function leaveRequestQueryHandlers(t: PeopleTables & { readonly leaveRequests: ScopedTable<LeaveRequestRow> }) {
  const table = t.leaveRequests
  const list: QueryHandlerRegistration<Record<string, never>, LeaveRequestDto[]> = {
    query: ListLeaveRequests,
    access: READ,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleLeaveRequest(ctx, t)).map(toLeaveRequest)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<LeaveRequestDto>> = {
    query: PageLeaveRequests,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await leaveRequestScope(ctx, t)], views: { mine: [{ approver_user_id: ctx.principal?.userId ?? '' }], open: [{ status: { in: openStates(LeaveRequestMachine) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { number: 'number', employeeId: 'employee_id', typeId: 'type_id' }
      )
      return { ...found, rows: found.rows.map(toLeaveRequest) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, LeaveRequestDto> = {
    query: GetLeaveRequest,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleLeaveRequest(ctx, t))(row)) throw new NotFoundError(__('İzin talebi bulunamadı.'))
      return toLeaveRequest(row)
    },
  }
  return [list, page, get]
}

export function leaveRequestCommandHandlers(t: LeaveTables, refs: LeaveRequestRefs, actions: LeaveRequestActions) {
  const table = t.leaveRequests
  /** Kişi yalnızca kendisi ve ekibi için izin açar; başkası bulunamaz. */
  async function assertOwn(ctx: HandlerContext, input: LeaveRequestInput) {
    if (!(await visibleLeaveRequest(ctx, t))({ employee_id: input.employeeId, approver_user_id: null }))
      throw new ValidationError(__('Geçersiz girdi'), [{ path: 'employeeId', message: __('kayıt bulunamadı') }])
  }
  const create: CommandHandlerRegistration<LeaveRequestInput, LeaveRequestDto> = {
    command: CreateLeaveRequest,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = withCustom(readLeaveRequestInput(r), input)
      r.done()
      return value
    },
    async handle(given, ctx) {
      const input = await applyLinks(refs, given)
      await assertRefs(refs, input)
      await assertOwn(ctx, input)
      const columns = columnsOf(input)
      const now = ctx.now().toISOString()
      const row: LeaveRequestRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(LeaveRequestSequence.code),
        ...columns,
        days: await planLeave(t, columns),
        approver_user_id: null,
        reject_reason: '',
        status: LeaveRequestMachine.initial,
        approval_request_id: null,
        approval_note: '',
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      if (input.custom) await ctx.customFields.set(RESOURCE, row.id, input.custom, { complete: true })
      ctx.audit.resource(RESOURCE, row.id)
      await signalLeaveRequest(ctx, 'create', toLeaveRequest(row))
      return toLeaveRequest(row)
    },
  }

  const update: CommandHandlerRegistration<LeaveRequestInput & { id: string; version: number }, LeaveRequestDto> = {
    command: UpdateLeaveRequest,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = withCustom(readLeaveRequestInput(r), input)
      r.done()
      return { ...value, id, version }
    },
    async handle(given, ctx) {
      const before = await table.lockForUpdate({ id: given.id })
      if (!before || !(await visibleLeaveRequest(ctx, t))(before)) throw new NotFoundError(__('İzin talebi bulunamadı.'))
      assertEditable(before)
      const input = await applyLinks(refs, given)
      await assertRefs(refs, input, before)
      await assertOwn(ctx, input)
      const columns = columnsOf(input)
      const patch = { ...columns, days: await planLeave(t, columns), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      const after: LeaveRequestRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, leaveRequestChanges(before, after))
      await signalLeaveRequest(ctx, 'update', toLeaveRequest(after), toLeaveRequest(before))
      return toLeaveRequest(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteLeaveRequest,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row || !(await visibleLeaveRequest(ctx, t))(row)) throw new NotFoundError(__('İzin talebi bulunamadı.'))
      assertEditable(row)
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

  return [create, update, remove, transition(t, actions, SubmitLeaveRequest, 'submit'), transition(t, actions, ApproveLeaveRequest, 'approve'), transition(t, actions, RejectLeaveRequest, 'reject'), transition(t, actions, CancelLeaveRequest, 'cancel'), shorten(t)]
}
