/** Bordro satırları, pusula, personel maliyeti ve banka dosyası sorguları. */
import { NotFoundError, ValidationError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetBankFile,
  GetEmployeeCost,
  GetPayrollLetterhead,
  GetSlip,
  ListSlips,
  PrepareBankFile,
  type BankFileRowDto,
  type EmployeeCostDto,
  type PayrollLetterheadDto,
  type SlipDetailDto,
  type SlipDto,
} from '../contracts/index.ts'
import { MONTH } from '../domain/calendar.ts'
import { tl } from '../domain/legal.ts'
import type { PayrollDeps } from './deps.ts'
import { toSlip, toSlipLine, type SlipRow } from './slip.ts'

const READ = { permission: 'payroll.period.read' } as const
const EXPORT = { permission: 'payroll.payment.export' } as const

const idOf = (key: string) => (input: unknown) => {
  const r = new InputReader(input)
  const value = r.text(key, { required: true, pattern: ID }) ?? ''
  r.done()
  return value
}
const periodInput = (input: unknown) => ({ periodId: idOf('periodId')(input) })

export async function slipDetail({ t }: PayrollDeps, row: SlipRow): Promise<SlipDetailDto> {
  const period = (await t.periods.findOne({ id: row.period_id }))!
  const lines = await t.slipLines.find({ slip_id: row.id }, { orderBy: [['sequence', 'asc']] })
  return { ...toSlip(row), lines: lines.map(toSlipLine), periodNumber: period.number, isPosted: period.status === 'posted' }
}

export function slipQueryHandlers(deps: PayrollDeps) {
  const { t, s } = deps
  const list: QueryHandlerRegistration<{ periodId: string }, SlipDto[]> = {
    query: ListSlips,
    access: READ,
    validate: periodInput,
    handle: async ({ periodId }) => (await t.slips.find({ period_id: periodId }, { orderBy: [['employee_no', 'asc']] })).map(toSlip),
  }
  const get: QueryHandlerRegistration<{ id: string }, SlipDetailDto> = {
    query: GetSlip,
    access: READ,
    validate: (input) => ({ id: idOf('id')(input) }),
    async handle({ id }) {
      const row = await t.slips.findOne({ id })
      if (!row) throw new NotFoundError(__('Bordro satırı bulunamadı.'))
      return slipDetail(deps, row)
    },
  }
  const letterhead: QueryHandlerRegistration<Record<string, never>, PayrollLetterheadDto> = { query: GetPayrollLetterhead, access: READ, handle: () => s.letterhead() }
  const cost: QueryHandlerRegistration<{ employeeId: string; period: string }, EmployeeCostDto | null> = {
    query: GetEmployeeCost,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const employeeId = r.text('employeeId', { required: true, pattern: ID }) ?? ''
      const period = r.text('period', { required: true, pattern: MONTH, patternMessage: __('YYYY-AA') }) ?? ''
      r.done()
      return { employeeId, period }
    },
    async handle({ employeeId, period }) {
      const row = await t.slips.findOne({ employee_id: employeeId, month: period })
      if (!row || (await t.periods.findOne({ id: row.period_id }))?.status !== 'posted') return null
      return { employeeId, period, days: row.days, gross: row.gross, employerCost: row.employer_cost }
    },
  }
  const bankFile: QueryHandlerRegistration<{ periodId: string }, BankFileRowDto[]> = {
    query: GetBankFile,
    access: EXPORT,
    validate: periodInput,
    async handle({ periodId }) {
      const rows: BankFileRowDto[] = []
      for (const p of await payable(deps, periodId))
        rows.push({ employeeNo: p.employee_no, employeeName: p.employee_name, iban: await s.iban(p.employee_id), amount: p.payable, description: sourceText('{month} ucret', { month: p.month }) })
      return rows
    },
  }
  return [list, get, letterhead, cost, bankFile]
}

/** Kesinleşmiş dönemin ödenecek satırları */
async function payable({ t }: PayrollDeps, periodId: string) {
  const period = await t.periods.findOne({ id: periodId })
  if (!period) throw new NotFoundError(__('Bordro dönemi bulunamadı.'))
  if (period.status !== 'posted') throw new ValidationError(__('Banka dosyası yalnızca kesinleşmiş dönem için hazırlanır.'))
  return (await t.slips.find({ period_id: periodId }, { orderBy: [['employee_no', 'asc']] })).filter((r) => !tl(r.payable).isZero())
}

export const prepareBankFileHandler = (deps: PayrollDeps): CommandHandlerRegistration<{ periodId: string }, void> => ({
  command: PrepareBankFile,
  access: EXPORT,
  validate: periodInput,
  async handle({ periodId }, ctx) {
    const rows = await payable(deps, periodId)
    const without: string[] = []
    for (const r of rows) if (!(await deps.s.maskedIban(r.employee_id))) without.push(r.employee_name)
    if (without.length) throw new ValidationError(__('IBAN kaydı olmayan personel var: {without}. Personel kartından ekleyin.', { without: without.join(', ') }))
    for (const r of rows) await deps.s.recordIbanView(r.employee_id)
    ctx.audit.resource('payroll.period', periodId)
  },
})
