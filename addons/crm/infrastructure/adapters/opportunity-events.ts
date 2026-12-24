/**
 * Fırsatlar: olay tüketicileri (üreten: atlas make:entity). Olay bir komuta çevrilir ve tüketicinin
 * transaction'ında çalışır; inbox aynı olayı ikinci kez işletmez.
 */
import type { SubscriberRegistry } from '@atlas/sdk'
import { QuotationLostV1 as SalesQuotationLostV1, QuotationWonV1 as SalesQuotationWonV1, parseQuotationLostV1 as parseSalesQuotationLostV1, parseQuotationWonV1 as parseSalesQuotationWonV1 } from '@atlas/addon-sales/contracts'
import { ApplyOpportunityEvent } from '../../application/opportunity-events.ts'

export function registerOpportunityEvents(subscribe: SubscriberRegistry): void {
  subscribe.register({
    name: 'crm.opportunity-quotation-won',
    event: SalesQuotationWonV1,
    async handle({ payload }, ctx) {
      const e = parseSalesQuotationWonV1(payload)
      await ctx.commands.dispatch(ApplyOpportunityEvent, {
        event: 'sales.quotation-won.v1',
        where: { quotation_id: e.quotationId },
        set: {},
        transition: 'win',
      })
    },
  })
  subscribe.register({
    name: 'crm.opportunity-quotation-lost',
    event: SalesQuotationLostV1,
    async handle({ payload }, ctx) {
      const e = parseSalesQuotationLostV1(payload)
      await ctx.commands.dispatch(ApplyOpportunityEvent, {
        event: 'sales.quotation-lost.v1',
        where: { quotation_id: e.quotationId },
        set: {},
        transition: 'lose',
      })
    },
  })
}
