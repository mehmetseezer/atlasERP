/**
 * Kıdem ve ihbar hesabı: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateTermination,
  DeleteTermination,
  GetTermination,
  ListTerminations,
  PageTerminations,
  UpdateTermination,
  ApproveTermination,
  ReverseTermination,
  TerminationMachine,
  type TerminationStatus,
  type TerminationDto,
  type TerminationInput,
} from '../contracts/index.ts'
import type { RecordRules } from './rules.ts'

export type TerminationRow = {
  id: string
  company_id: string
  number: string
  employee_id: string
  hired_on: string
  last_day: string
  monthly_wage: string | null
  benefits: string | null
  severance_due: number
  notice_due: number
  unused_leave_days: string | null
  seniority_days: number | null
  notice_weeks: number | null
  severance: string | null
  notice_pay: string | null
  leave_pay: string | null
  sgk_total: string | null
  sgk_base: string | null
  sgk_employer: string | null
  tax_base: string | null
  income_tax: string | null
  stamp_tax: string | null
  net: string | null
  /** 1: ayın bordro satırından sonra hesaplandı, önceki matraha o satır da katıldı */
  after_slip: number
  reverse_reason: string
  notes: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'payroll.termination.read' } as const
const CREATE = { permission: 'payroll.termination.create' } as const
const UPDATE = { permission: 'payroll.termination.update' } as const
const DELETE = { permission: 'payroll.termination.delete' } as const
const RESOURCE = 'payroll.termination'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const TerminationSequence = translated({
  code: RESOURCE,
  pattern: 'CK-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Çıkış hesabı',
} as const)
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toTermination(r: TerminationRow): TerminationDto {
  return {
    id: r.id,
    number: r.number,
    employeeId: r.employee_id,
    hiredOn: r.hired_on,
    lastDay: r.last_day,
    monthlyWage: r.monthly_wage,
    benefits: r.benefits,
    severanceDue: r.severance_due === 1,
    noticeDue: r.notice_due === 1,
    unusedLeaveDays: r.unused_leave_days,
    seniorityDays: r.seniority_days,
    noticeWeeks: r.notice_weeks,
    severance: r.severance,
    noticePay: r.notice_pay,
    leavePay: r.leave_pay,
    sgkTotal: r.sgk_total,
    sgkBase: r.sgk_base,
    sgkEmployer: r.sgk_employer,
    taxBase: r.tax_base,
    incomeTax: r.income_tax,
    stampTax: r.stamp_tax,
    net: r.net,
    reverseReason: r.reverse_reason,
    notes: r.notes,
    status: r.status as TerminationStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readTerminationInput(r: InputReader): TerminationInput {
  const employeeId = r.text('employeeId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const hiredOn = r.text('hiredOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const lastDay = r.text('lastDay', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const monthlyWage = r.text('monthlyWage', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('monthlyWage', monthlyWage, { min: '0.01' })
  const benefits = r.text('benefits', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('benefits', benefits, { min: '0' })
  const severanceDue = r.bool('severanceDue') ?? false
  const noticeDue = r.bool('noticeDue') ?? false
  const unusedLeaveDays = r.text('unusedLeaveDays', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('unusedLeaveDays', unusedLeaveDays, { min: '0' })
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    employeeId: employeeId as string,
    hiredOn: hiredOn as string,
    lastDay: lastDay as string,
    ...(monthlyWage !== undefined ? { monthlyWage } : {}),
    ...(benefits !== undefined ? { benefits } : {}),
    severanceDue,
    noticeDue,
    ...(unusedLeaveDays !== undefined ? { unusedLeaveDays } : {}),
    notes,
  }
}

const columnsOf = (input: TerminationInput) => ({
    employee_id: input.employeeId,
    hired_on: input.hiredOn,
    last_day: input.lastDay,
    monthly_wage: input.monthlyWage ?? null,
    benefits: input.benefits ?? null,
    severance_due: input.severanceDue ? 1 : 0,
    notice_due: input.noticeDue ? 1 : 0,
    unused_leave_days: input.unusedLeaveDays ?? null,
    notes: input.notes ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/termination-refs.ts). */
export interface TerminationRefs {
  employeeId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: TerminationRefs, input: TerminationInput, before?: TerminationRow) {
  const links = [
    { path: 'employeeId', value: input.employeeId, old: before?.employee_id, find: refs.employeeId },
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
export const terminationChanges = (before: TerminationRow, after: TerminationRow) =>
  auditDiff({ ...toTermination(before) }, { ...toTermination(after) }, ['employeeId', 'hiredOn', 'lastDay', 'monthlyWage', 'benefits', 'severanceDue', 'noticeDue', 'unusedLeaveDays', 'seniorityDays', 'noticeWeeks', 'severance', 'noticePay', 'leavePay', 'sgkTotal', 'sgkBase', 'sgkEmployer', 'taxBase', 'incomeTax', 'stampTax', 'net', 'reverseReason', 'notes', 'status'])

const statusLabel = (id: string) => TerminationMachine.states.find((st) => st.id === id)?.label ?? id

/** Kayıt yalnızca başlangıç durumundayken düzenlenir ve silinir. */
function assertEditable(row: TerminationRow) {
  if (row.status !== TerminationMachine.initial)
    throw new ValidationError(
      __('Yalnızca "{initial}" durumundaki kayıt değiştirilebilir (şu an: {status}).', { initial: statusLabel(TerminationMachine.initial), status: statusLabel(row.status) }),
      []
    )
}

type StepId = (typeof TerminationMachine.transitions)[number]['id']
/** Geçişin iş kuralı; sonucu yayımlar ve yazılacak kolonları döner. `reason`: geri almada sorulan neden. */
export type TerminationSteps = Readonly<Record<StepId, (row: TerminationRow, ctx: HandlerContext, reason: string) => Promise<Partial<TerminationRow>>>>

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition<I extends { readonly id: string; readonly version: number }>(
  table: ScopedTable<TerminationRow>,
  command: CommandHandlerRegistration<I, TerminationDto>['command'],
  id: StepId,
  steps: TerminationSteps
): CommandHandlerRegistration<I & { readonly reverseReason?: string }, TerminationDto> {
  const step = TerminationMachine.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: `payroll.termination.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const reason = id === 'reverse' ? { reverseReason: r.text('reverseReason', { required: true, max: 200 }) ?? '' } : {}
      r.done()
      return { id: recordId, version, ...reason } as unknown as I
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Çıkış hesabı bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      const patch = { ...(await steps[id](before, ctx, input.reverseReason ?? '')), status: step.to, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: TerminationRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, terminationChanges(before, after))
      return toTermination(after)
    },
  }
}

export function terminationQueryHandlers(table: ScopedTable<TerminationRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, TerminationDto[]> = {
    query: ListTerminations,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toTermination)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<TerminationDto>> = {
    query: PageTerminations,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }], open: [{ status: { in: openStates(TerminationMachine) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { number: 'number', employeeId: 'employee_id' }
      )
      return { ...found, rows: found.rows.map(toTermination) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, TerminationDto> = {
    query: GetTermination,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Çıkış hesabı bulunamadı.'))
      return toTermination(row)
    },
  }
  return [list, page, get]
}

export function terminationCommandHandlers(table: ScopedTable<TerminationRow>, refs: TerminationRefs, rules: RecordRules<TerminationInput, TerminationRow>, steps: TerminationSteps) {
  const create: CommandHandlerRegistration<TerminationInput, TerminationDto> = {
    command: CreateTermination,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readTerminationInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const derived = await rules.write(input, ctx)
      const now = ctx.now().toISOString()
      const row: TerminationRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(TerminationSequence.code),
        ...columnsOf(input),
        seniority_days: null,
        notice_weeks: null,
        severance: null,
        notice_pay: null,
        leave_pay: null,
        sgk_total: null,
        sgk_base: null,
        sgk_employer: null,
        tax_base: null,
        income_tax: null,
        stamp_tax: null,
        net: null,
        after_slip: 0,
        reverse_reason: '',
        ...derived,
        status: TerminationMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toTermination(row)
    },
  }

  const update: CommandHandlerRegistration<TerminationInput & { id: string; version: number }, TerminationDto> = {
    command: UpdateTermination,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readTerminationInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Çıkış hesabı bulunamadı.'))
      assertEditable(before)
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), ...(await rules.write(input, ctx, before)), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: TerminationRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, terminationChanges(before, after))
      return toTermination(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteTermination,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Çıkış hesabı bulunamadı.'))
      assertEditable(row)
      await rules.remove?.(row)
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

  return [create, update, remove, transition(table, ApproveTermination, 'approve', steps), transition(table, ReverseTermination, 'reverse', steps)]
}
