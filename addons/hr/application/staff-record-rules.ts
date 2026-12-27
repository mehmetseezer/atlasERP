/** Personele bağlı kayıtların kuralları: zimmet, belge geçerliliği ve vardiya ataması. */
import { ValidationError, __ } from '@atlas/kernel'
import { localDate, type HandlerContext, type ScopedTable } from '@atlas/sdk'
import type { AssetIssueInput, EmployeeDocumentInput, ShiftAssignmentInput } from '../contracts/index.ts'
import { addMonths, isDate } from '../domain/leave.ts'
import { overlaps } from '../domain/shift.ts'
import type { AssetIssueRow, DocumentTypeTables, PeopleTables, ShiftAssignmentRow } from './rows.ts'

type Issue = { path: string; message: string }
const reject = (issues: readonly Issue[]) => {
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), [...issues])
}
const invalidDates = (values: Readonly<Record<string, string | null | undefined>>): Issue[] =>
  Object.entries(values).flatMap(([path, value]) => (value && !isDate(value) ? [{ path, message: __('geçerli bir tarih değil') }] : []))
const dmy = (iso: string) => iso.split('-').reverse().join('.')

async function assertEmployed(people: PeopleTables, employeeId: string) {
  if ((await people.employees.findOne({ id: employeeId }))?.stage === 'terminated') reject([{ path: 'employeeId', message: __('personel işten ayrılmış') }])
}

export async function assertAssetIssue(people: PeopleTables, input: AssetIssueInput): Promise<void> {
  reject(invalidDates({ issuedOn: input.issuedOn, dueOn: input.dueOn }))
  if (input.dueOn && input.dueOn < input.issuedOn) reject([{ path: 'dueOn', message: __('teslim tarihinden önce olamaz') }])
  await assertEmployed(people, input.employeeId)
}

/** Teslim yalnızca çalışana yapılır; iade ve kayıp tarihi teslimle bugün arasındadır. */
export async function assertAssetStep(people: PeopleTables, ctx: Pick<HandlerContext, 'now'>, row: AssetIssueRow, step: 'issue' | 'return' | 'lose'): Promise<void> {
  if (step === 'issue') return assertEmployed(people, row.employee_id)
  reject(invalidDates({ returnedOn: row.returned_on }))
  if (row.returned_on! < row.issued_on) reject([{ path: 'returnedOn', message: __('teslim tarihinden ({issued_on}) önce olamaz', { issued_on: dmy(row.issued_on) }) }])
  if (row.returned_on! > localDate(ctx.now())) reject([{ path: 'returnedOn', message: __('gelecekte olamaz') }])
}

/** Bitiş verilmediyse belge türünün geçerlilik süresinden hesaplanır. */
export async function withValidity<T extends EmployeeDocumentInput>(t: DocumentTypeTables, input: T): Promise<T> {
  reject(invalidDates({ issuedOn: input.issuedOn, validUntil: input.validUntil }))
  if (input.validUntil) {
    if (input.validUntil < input.issuedOn) reject([{ path: 'validUntil', message: __('belge tarihinden önce olamaz') }])
    return input
  }
  const months = (await t.documentTypes.findOne({ id: input.typeId }))?.validity_months
  return months ? { ...input, validUntil: addMonths(input.issuedOn, months) } : input
}

/** Bir personelin aynı günde tek vardiyası olur. */
export async function assertAssignment(people: PeopleTables, table: ScopedTable<ShiftAssignmentRow>, input: ShiftAssignmentInput, selfId?: string): Promise<void> {
  reject(invalidDates({ startDate: input.startDate, endDate: input.endDate }))
  if (input.endDate && input.endDate < input.startDate) reject([{ path: 'endDate', message: __('başlangıçtan önce olamaz') }])
  await assertEmployed(people, input.employeeId)
  const range = { from: input.startDate, to: input.endDate ?? null }
  const clash = (await table.find({ employee_id: input.employeeId })).find((r) => r.id !== selfId && overlaps(range, { from: r.start_date, to: r.end_date }))
  if (clash)
    reject([{ path: 'startDate', message: __('personelin {start_date} - {end_date} vardiyasıyla çakışıyor; önce onu bitirin', { start_date: dmy(clash.start_date), end_date: clash.end_date ? dmy(clash.end_date) : __('süresiz') }) }])
}
