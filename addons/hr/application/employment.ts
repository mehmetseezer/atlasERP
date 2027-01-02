/**
 * İstihdam dönemleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __, translated } from '@atlas/kernel'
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
  CreateEmployment,
  DeleteEmployment,
  GetEmployment,
  ListEmployments,
  UpdateEmployment,
  StartEmployment,
  TerminateEmployment,
  EmploymentMachine,
  PageEmployments,
  type EmploymentStatus,
  type EmploymentContractType,
  type EmploymentWorkType,
  type EmploymentDto,
  type EmploymentInput,
} from '../contracts/index.ts'
import { assertTerminable, assertEmploymentRules, defaultProbationEnd, endEmployment, startEmployment, syncEmployee } from './employment-rules.ts'
import type { EmploymentRow, EmploymentTables } from './rows.ts'

export type { EmploymentRow } from './rows.ts'

const READ = { permission: 'hr.employment.read' } as const
const CREATE = { permission: 'hr.employment.create' } as const
const UPDATE = { permission: 'hr.employment.update' } as const
const DELETE = { permission: 'hr.employment.delete' } as const
const RESOURCE = 'hr.employment'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const EmploymentSequence = translated({
  code: RESOURCE,
  pattern: 'IST-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'İstihdam dönemi',
} as const)
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toEmployment(r: EmploymentRow): EmploymentDto {
  return {
    id: r.id,
    number: r.number,
    employeeId: r.employee_id,
    startDate: r.start_date,
    departmentId: r.department_id,
    positionId: r.position_id,
    managerId: r.manager_id,
    contractType: r.contract_type as EmploymentContractType,
    workType: r.work_type as EmploymentWorkType,
    probationEnd: r.probation_end,
    sgkWorkplace: r.sgk_workplace,
    sgkNo: r.sgk_no,
    contractEnd: r.contract_end,
    noticeOn: r.notice_on,
    endDate: r.end_date,
    terminationCodeId: r.termination_code_id,
    terminationReason: r.termination_reason,
    remainingLeave: r.remaining_leave,
    status: r.status as EmploymentStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readEmploymentInput(r: InputReader): EmploymentInput {
  const employeeId = r.text('employeeId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const startDate = r.text('startDate', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const departmentId = r.text('departmentId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const positionId = r.text('positionId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const managerId = r.text('managerId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const contractType = r.text('contractType', { required: true, pattern: /^(indefinite|fixed)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const workType = r.text('workType', { required: true, pattern: /^(full|part|remote)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const probationEnd = r.text('probationEnd', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const sgkWorkplace = r.text('sgkWorkplace', { max: 200 }) ?? ''
  const sgkNo = r.text('sgkNo', { max: 200 }) ?? ''
  const contractEnd = r.text('contractEnd', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const noticeOn = r.text('noticeOn', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const endDate = r.text('endDate', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const terminationCodeId = r.text('terminationCodeId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const terminationReason = r.text('terminationReason', { max: 2000 }) ?? ''
  return {
    employeeId: employeeId as string,
    startDate: startDate as string,
    departmentId: departmentId as string,
    positionId: positionId as string,
    ...(managerId !== undefined ? { managerId } : {}),
    contractType: contractType as EmploymentContractType,
    workType: workType as EmploymentWorkType,
    ...(probationEnd !== undefined ? { probationEnd } : {}),
    sgkWorkplace,
    sgkNo,
    ...(contractEnd !== undefined ? { contractEnd } : {}),
    ...(noticeOn !== undefined ? { noticeOn } : {}),
    ...(endDate !== undefined ? { endDate } : {}),
    ...(terminationCodeId !== undefined ? { terminationCodeId } : {}),
    terminationReason,
  }
}

const columnsOf = (input: EmploymentInput) => ({
    employee_id: input.employeeId,
    start_date: input.startDate,
    department_id: input.departmentId,
    position_id: input.positionId,
    manager_id: input.managerId ?? null,
    contract_type: input.contractType,
    work_type: input.workType,
    probation_end: input.probationEnd ?? null,
    sgk_workplace: input.sgkWorkplace ?? '',
    sgk_no: input.sgkNo ?? '',
    contract_end: input.contractEnd ?? null,
    notice_on: input.noticeOn ?? null,
    end_date: input.endDate ?? null,
    termination_code_id: input.terminationCodeId ?? null,
    termination_reason: input.terminationReason ?? '',
})

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends EmploymentInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'custom', message: __('alan kodu → değer nesnesi olmalı') }])
  return { ...value, custom: custom as Record<string, unknown> }
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/employment-refs.ts). */
export interface EmploymentRefs {
  employeeId(id: string): Promise<unknown>
  departmentId(id: string): Promise<unknown>
  positionId(id: string): Promise<unknown>
  managerId(id: string): Promise<unknown>
  terminationCodeId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: EmploymentRefs, input: EmploymentInput, before?: EmploymentRow) {
  const links = [
    { path: 'employeeId', value: input.employeeId, old: before?.employee_id, find: refs.employeeId },
    { path: 'departmentId', value: input.departmentId, old: before?.department_id, find: refs.departmentId },
    { path: 'positionId', value: input.positionId, old: before?.position_id, find: refs.positionId },
    { path: 'managerId', value: input.managerId, old: before?.manager_id, find: refs.managerId },
    { path: 'terminationCodeId', value: input.terminationCodeId, old: before?.termination_code_id, find: refs.terminationCodeId },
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

/** Geçmişte görünen alan farkı */
export const employmentChanges = (before: EmploymentRow, after: EmploymentRow) =>
  auditDiff({ ...toEmployment(before) }, { ...toEmployment(after) }, ['employeeId', 'startDate', 'departmentId', 'positionId', 'managerId', 'contractType', 'workType', 'probationEnd', 'sgkWorkplace', 'sgkNo', 'contractEnd', 'noticeOn', 'endDate', 'terminationCodeId', 'terminationReason', 'remainingLeave', 'status'])

const statusLabel = (id: string) => EmploymentMachine.states.find((st) => st.id === id)?.label ?? id

function assertEditable(row: EmploymentRow) {
  if (!(EmploymentMachine.editable as readonly string[]).includes(row.status))
    throw new ValidationError(__('"{status}" durumundaki kayıt değiştirilemez.', { status: statusLabel(row.status) }), [])
}

/** Silme yalnızca başlangıç durumunda. */
function assertDeletable(row: EmploymentRow) {
  if (row.status !== EmploymentMachine.initial)
    throw new ValidationError(__('Yalnızca "{initial}" durumundaki kayıt silinebilir (şu an: {status}).', { initial: statusLabel(EmploymentMachine.initial), status: statusLabel(row.status) }), [])
}

/** Düğmeden önce dolu olması gereken alanlar: kolon ve ekrandaki adı */
const REQUIRED: Partial<Record<(typeof EmploymentMachine.transitions)[number]['id'], ReadonlyArray<readonly [keyof EmploymentRow, string]>>> = translated({
  'terminate': [['end_date', 'Son çalışma günü'], ['termination_code_id', 'Çıkış nedeni']],
})
/** Düğme için doldurulması gereken alanların adları */
export const missingEmploymentFields = (row: EmploymentRow, id: keyof typeof REQUIRED): string[] =>
  (REQUIRED[id] ?? []).filter(([column]) => row[column] === null || row[column] === '').map(([, label]) => label)
function assertFilled(row: EmploymentRow, id: keyof typeof REQUIRED) {
  const missing = missingEmploymentFields(row, id)
  if (missing.length) throw new ValidationError(__('Önce şu alanları doldurup kaydedin: {missing}.', { missing: missing.join(', ') }), [])
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  t: EmploymentTables,
  command: CommandHandlerRegistration<{ id: string; version: number }, EmploymentDto>['command'],
  id: (typeof EmploymentMachine.transitions)[number]['id']
): CommandHandlerRegistration<{ id: string; version: number }, EmploymentDto> {
  const table = t.employments
  const step = EmploymentMachine.transitions.find((x) => x.id === id)!
  return {
    command: command,
    access: { permission: `hr.employment.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id: recordId, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('İstihdam dönemi bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      assertFilled(before, id)
      if (id === 'terminate') await assertTerminable(t, ctx, before)
      const remaining = id === 'terminate' ? await endEmployment(t, ctx, before) : null
      const patch = { status: step.to, remaining_leave: remaining, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: EmploymentRow = { ...before, ...patch, version }
      if (id === 'start') await startEmployment(t, ctx, after)
      ctx.audit.resource(RESOURCE, after.id, employmentChanges(before, after))
      return toEmployment(after)
    },
  }
}

export function employmentQueryHandlers(table: ScopedTable<EmploymentRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, EmploymentDto[]> = {
    query: ListEmployments,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toEmployment)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<EmploymentDto>> = {
    query: PageEmployments,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }], open: [{ status: { in: openStates(EmploymentMachine) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { number: 'number', employeeId: 'employee_id', departmentId: 'department_id', positionId: 'position_id', managerId: 'manager_id' }
      )
      return { ...found, rows: found.rows.map(toEmployment) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, EmploymentDto> = {
    query: GetEmployment,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('İstihdam dönemi bulunamadı.'))
      return toEmployment(row)
    },
  }
  return [list, page, get]
}

export function employmentCommandHandlers(t: EmploymentTables, refs: EmploymentRefs) {
  const table = t.employments
  const create: CommandHandlerRegistration<EmploymentInput, EmploymentDto> = {
    command: CreateEmployment,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = withCustom(readEmploymentInput(r), input)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      await assertEmploymentRules(t, input)
      const now = ctx.now().toISOString()
      const row: EmploymentRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(EmploymentSequence.code),
        ...columnsOf(input),
        probation_end: input.probationEnd ?? (await defaultProbationEnd(t, input.startDate)),
        remaining_leave: null,
        status: EmploymentMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      if (input.custom) await ctx.customFields.set(RESOURCE, row.id, input.custom, { complete: true })
      ctx.audit.resource(RESOURCE, row.id)
      return toEmployment(row)
    },
  }

  const update: CommandHandlerRegistration<EmploymentInput & { id: string; version: number }, EmploymentDto> = {
    command: UpdateEmployment,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = withCustom(readEmploymentInput(r), input)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('İstihdam dönemi bulunamadı.'))
      assertEditable(before)
      await assertRefs(refs, input, before)
      await assertEmploymentRules(t, input, before)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      const after: EmploymentRow = { ...before, ...patch, version }
      if (after.status === 'active') await syncEmployee(t, ctx, after, before)
      ctx.audit.resource(RESOURCE, after.id, employmentChanges(before, after))
      return toEmployment(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteEmployment,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('İstihdam dönemi bulunamadı.'))
      assertDeletable(row)
      if (await t.sgkFilings.findOne({ kind: 'entry', source_id: row.id })) throw new ValidationError(__('İşe giriş SGK\'ya bildirilmiş. Önce SGK\'daki bildirimi iptal edip SGK bildirimleri sayfasından geri alın.'), [])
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

  return [create, update, remove, transition(t, StartEmployment, 'start'), transition(t, TerminateEmployment, 'terminate')]
}
