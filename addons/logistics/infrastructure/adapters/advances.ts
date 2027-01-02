/** Sefer avansının finanstaki karşılığı: nakliyecide ödeme taslağı, şoförde ödeme talebi. */
import { AuthorizationError, ConflictError, NotFoundError, __, sourceText } from '@atlas/kernel'
import { withInputLabels } from '@atlas/sdk'
import { CancelPaymentRequest, CreatePayment, CreatePaymentRequest, DeletePayment, GetPayment, GetTreasuryLookups, ListPaymentRequests, type PaymentRequestStatus } from '@atlas/addon-finance/contracts'
import type { TripAdvanceState } from '../../contracts/index.ts'
import type { AdvanceService } from '../../application/deps.ts'
import type { Buses } from './services.ts'

const SOURCE = 'logistics.advance'
const STATUSES = ['open', 'paid', 'cancelled'] as const satisfies readonly PaymentRequestStatus[]
const PAYMENT_STATES = { draft: 'open', posted: 'paid', cancelled: 'cancelled' } as const

async function explain<T>(permission: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (!(error instanceof AuthorizationError)) throw error
    throw new AuthorizationError(__('Bunun için rolünüzde finans izni de olmalı: {permission}.', { permission }), { cause: error })
  }
}

export const advanceService = (bus: () => Buses): AdvanceService => ({
  payCarrier: ({ partnerId, amount, date, accountId, reference }) =>
    explain('finance.payment.create', () =>
      withInputLabels({ partnerId: __('Cari'), cashboxId: __('Kasa ya da banka'), bankAccountId: __('Kasa ya da banka') }, async () => {
        const [kind, id] = accountId.split(':')
        return (await bus().commands.dispatch(CreatePayment, { direction: 'out', partnerId, date, amount, isAdvance: true, reference, ...(kind === 'bank' ? { bankAccountId: id! } : { cashboxId: id ?? '' }) })).id
      })
    ),
  payDriver: ({ advanceId, tripNo, name, amount, date }) =>
    explain('finance.payment-request.create', async () => {
      await bus().commands.dispatch(CreatePaymentRequest, { sourceType: SOURCE, sourceId: advanceId, sourceNo: tripNo, payeeName: name, amount, dueDate: date, description: sourceText('Sefer avansı') })
    }),
  async withdraw({ id, paymentId }) {
    if (!paymentId) {
      try {
        await explain('finance.payment-request.create', () => bus().commands.dispatch(CancelPaymentRequest, { sourceType: SOURCE, sourceId: id }))
        return true
      } catch (error) {
        if (error instanceof ConflictError) return false
        throw error
      }
    }
    return explain('finance.payment.create', async () => {
      try {
        const { status } = await bus().queries.ask(GetPayment, { id: paymentId })
        if (status === 'posted') return false
        if (status === 'draft') await bus().commands.dispatch(DeletePayment, { id: paymentId })
      } catch (error) {
        // Finansta silinen taslak geri çekilmiş sayılır.
        if (!(error instanceof NotFoundError)) throw error
      }
      return true
    })
  },
  async states(rows) {
    const states = new Map<string, TripAdvanceState>()
    for (const { id, paymentId } of rows.filter((r) => r.paymentId)) {
      try {
        states.set(id, PAYMENT_STATES[(await bus().queries.ask(GetPayment, { id: paymentId! })).status])
      } catch (error) {
        if (error instanceof NotFoundError) states.set(id, 'cancelled')
        else if (!(error instanceof AuthorizationError)) throw error
      }
    }
    if (rows.some((r) => !r.paymentId)) {
      try {
        for (const status of STATUSES) for (const x of await bus().queries.ask(ListPaymentRequests, { status })) if (x.sourceType === SOURCE) states.set(x.sourceId, status)
      } catch (error) {
        if (!(error instanceof AuthorizationError)) throw error
      }
    }
    return states
  },
  async accounts() {
    try {
      return (await bus().queries.ask(GetTreasuryLookups, {})).accounts.filter((a) => a.currencyCode === 'TRY').map((a) => ({ value: `${a.kind}:${a.id}`, label: a.name }))
    } catch (error) {
      if (error instanceof AuthorizationError) return []
      throw error
    }
  },
})
