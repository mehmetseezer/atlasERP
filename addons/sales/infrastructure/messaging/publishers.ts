import type { PublisherRegistry } from '@atlas/sdk'
import {
  OrderCancelledV1,
  OrderConfirmedV1,
  OrderDoneV1,
  QuotationLostV1,
  QuotationRevisedV1,
  QuotationSentV1,
  QuotationWonV1,
  ReturnConfirmedV1,
  parseOrderConfirmedV1,
  parseOrderRefV1,
  parseQuotationLostV1,
  parseQuotationRevisedV1,
  parseQuotationSentV1,
  parseQuotationWonV1,
  parseReturnConfirmedV1,
} from '../../contracts/index.ts'

export function registerPublishers(publish: PublisherRegistry): void {
  publish.register({ event: QuotationSentV1, validate: parseQuotationSentV1 })
  publish.register({ event: QuotationRevisedV1, validate: parseQuotationRevisedV1 })
  publish.register({ event: QuotationWonV1, validate: parseQuotationWonV1 })
  publish.register({ event: QuotationLostV1, validate: parseQuotationLostV1 })
  publish.register({ event: OrderConfirmedV1, validate: parseOrderConfirmedV1 })
  publish.register({ event: OrderCancelledV1, validate: parseOrderRefV1 })
  publish.register({ event: OrderDoneV1, validate: parseOrderRefV1 })
  publish.register({ event: ReturnConfirmedV1, validate: parseReturnConfirmedV1 })
}
