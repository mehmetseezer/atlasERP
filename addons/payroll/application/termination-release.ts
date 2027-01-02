/** İbraname (6098 md. 420, ADR-0083): türü ve tutarı yazılı alacaklar. */
import { NotFoundError, __ } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetTerminationRelease, type TerminationReleaseDto } from '../contracts/index.ts'
import { addMonths } from '../domain/calendar.ts'
import type { PayrollDeps } from './deps.ts'

/** İbraname iş sözleşmesinin bitiminden en az bir ay sonra imzalanırsa geçerlidir. */
export const releaseFrom = (lastDay: string): string => addMonths(lastDay, 1)

export function terminationReleaseHandler(deps: PayrollDeps): QueryHandlerRegistration<{ id: string }, TerminationReleaseDto> {
  return {
    query: GetTerminationRelease,
    access: { permission: 'payroll.termination.read' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle({ id }) {
      const row = await deps.t.terminations.findOne({ id })
      if (!row) throw new NotFoundError(__('Çıkış hesabı bulunamadı.'))
      return {
        company: await deps.s.letterhead(),
        employeeName: await deps.s.employeeName(row.employee_id),
        number: row.number,
        hiredOn: row.hired_on,
        lastDay: row.last_day,
        severance: row.severance ?? '0',
        noticePay: row.notice_pay ?? '0',
        leavePay: row.leave_pay ?? '0',
        unusedLeaveDays: row.unused_leave_days ?? '0',
        sgk: row.sgk_total ?? '0',
        incomeTax: row.income_tax ?? '0',
        stampTax: row.stamp_tax ?? '0',
        net: row.net ?? '0',
        releaseFrom: releaseFrom(row.last_day),
        isApproved: row.status === 'approved',
      }
    },
  }
}
