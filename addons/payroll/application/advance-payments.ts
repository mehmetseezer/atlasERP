/** Avansın ödeme talebi (ADR-0071): net ücret gibi finansta ödenir, bordroda taksit taksit kesilir. */
import { Money, sourceText } from '@atlas/kernel'
import type { AdvancePayments } from './advance.ts'
import type { PayrollDeps } from './deps.ts'

const SOURCE = 'payroll.advance'

export const advancePayments = ({ s }: PayrollDeps): AdvancePayments => ({
  async request(row) {
    const payments = s.payments()
    if (!payments) return
    await payments.request({
      sourceType: SOURCE,
      sourceId: row.id,
      sourceNo: row.number,
      payee: await s.employeeName(row.employee_id),
      amount: Money.parse(row.amount, 'TRY').toDecimalString(),
      dueDate: row.paid_on,
      description: sourceText('Personel avansı'),
    })
  },
  withdraw: async (row) => (await s.payments()?.cancel(row.id, SOURCE)) ?? false,
})
