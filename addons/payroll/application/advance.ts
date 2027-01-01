/**
 * Avanslar: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __, translated } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateAdvance,
  DeleteAdvance,
  GetAdvance,
  ListAdvances,
  PageAdvances,
  UpdateAdvance,
  type AdvanceDto,
  type AdvanceInput,
} from '../contracts/index.ts'
import type { RecordRules } from './rules.ts'

export type AdvanceRow = {
  id: string
  company_id: string
  number: string
  employee_id: string
  paid_on: string
  amount: string
  installments: number
  remaining: string | null
  notes: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'payroll.advance.read' } as const
const CREATE = { permission: 'payroll.advance.create' } as const
const UPDATE = { permission: 'payroll.advance.update' } as const
const DELETE = { permission: 'payroll.advance.delete' } as const
const RESOURCE = 'payroll.advance'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const AdvanceSequence = translated({
  code: RESOURCE,
  pattern: 'AV-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Avans',
} as const)
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toAdvance(r: AdvanceRow): AdvanceDto {
  return {
    id: r.id,
    number: r.number,
    employeeId: r.employee_id,
    paidOn: r.paid_on,
    amount: r.amount,
    installments: r.installments,
    remaining: r.remaining,
    notes: r.notes,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readAdvanceInput(r: InputReader): AdvanceInput {
  const employeeId = r.text('employeeId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const paidOn = r.text('paidOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const amount = r.text('amount', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('amount', amount, { min: '0.01' })
  const installments = r.int('installments', { required: true, min: 1, max: 60 })
  const notes = r.text('notes', { max: 200 }) ?? ''
  return {
    employeeId: employeeId as string,
    paidOn: paidOn as string,
    amount: amount as string,
    installments: installments as number,
    notes,
  }
}

const columnsOf = (input: AdvanceInput) => ({
    employee_id: input.employeeId,
    paid_on: input.paidOn,
    amount: input.amount,
    installments: input.installments,
    notes: input.notes ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/advance-refs.ts). */
export interface AdvanceRefs {
  employeeId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: AdvanceRefs, input: AdvanceInput, before?: AdvanceRow) {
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
export const advanceChanges = (before: AdvanceRow, after: AdvanceRow) =>
  auditDiff({ ...toAdvance(before) }, { ...toAdvance(after) }, ['employeeId', 'paidOn', 'amount', 'installments', 'remaining', 'notes'])

export function advanceQueryHandlers(table: ScopedTable<AdvanceRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, AdvanceDto[]> = {
    query: ListAdvances,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toAdvance)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<AdvanceDto>> = {
    query: PageAdvances,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { number: 'number', employeeId: 'employee_id' }
      )
      return { ...found, rows: found.rows.map(toAdvance) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, AdvanceDto> = {
    query: GetAdvance,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Avans bulunamadı.'))
      return toAdvance(row)
    },
  }
  return [list, page, get]
}

/** Avansın ödemesi finansındır (ADR-0071): kayıt ödeme talebi açar, ödenince 196 hesabı borçlanır. finance yoksa çağrılar boştur. */
export interface AdvancePayments {
  request(row: AdvanceRow): Promise<void>
  /** Ödenmiş avansta hata verir; açık talep geri çekildiyse `true` */
  withdraw(row: AdvanceRow): Promise<boolean>
}

export function advanceCommandHandlers(table: ScopedTable<AdvanceRow>, refs: AdvanceRefs, rules: RecordRules<AdvanceInput, AdvanceRow>, payments: AdvancePayments) {
  const create: CommandHandlerRegistration<AdvanceInput, AdvanceDto> = {
    command: CreateAdvance,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readAdvanceInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const derived = await rules.write(input, ctx)
      const now = ctx.now().toISOString()
      const row: AdvanceRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(AdvanceSequence.code),
        ...columnsOf(input),
        remaining: null,
        ...derived,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      await payments.request(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toAdvance(row)
    },
  }

  const update: CommandHandlerRegistration<AdvanceInput & { id: string; version: number }, AdvanceDto> = {
    command: UpdateAdvance,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readAdvanceInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Avans bulunamadı.'))
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), ...(await rules.write(input, ctx, before)), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: AdvanceRow = { ...before, ...patch, version }
      // Talepten önce açılmış avansın talebi yoktur; sonradan da açılmaz, çünkü parası elden verilmiştir.
      const moved = before.employee_id !== after.employee_id || before.paid_on !== after.paid_on || Number(before.amount) !== Number(after.amount)
      if (moved && (await payments.withdraw(before))) await payments.request(after)
      ctx.audit.resource(RESOURCE, after.id, advanceChanges(before, after))
      return toAdvance(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteAdvance,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Avans bulunamadı.'))
      await rules.remove?.(row)
      await payments.withdraw(row)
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

  return [create, update, remove]
}
