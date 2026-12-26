import type { PublisherRegistry } from '@atlas/sdk'
import {
  DeliveryDoneV1,
  DeliveryRequestedV1,
  LowStockV1,
  ReorderSuggestedV1,
  ReceiptDoneV1,
  SubcontractChangedV1,
  ReturnReceivedV1,
  ReturnShippedV1,
  TransferCancelledV1,
  ValuationPostedV1,
  parseDeliveryRequestedV1,
  parseLowStockV1,
  parseReorderSuggestedV1,
  parseSubcontractChangedV1,
  parseTransferCancelledV1,
  parseTransferDoneV1,
  parseValuationPostedV1,
} from '../../contracts/index.ts'

export function registerPublishers(publish: PublisherRegistry): void {
  publish.register({ event: DeliveryDoneV1, validate: parseTransferDoneV1 })
  publish.register({ event: ReceiptDoneV1, validate: parseTransferDoneV1 })
  publish.register({ event: ReturnReceivedV1, validate: parseTransferDoneV1 })
  publish.register({ event: ReturnShippedV1, validate: parseTransferDoneV1 })
  publish.register({ event: TransferCancelledV1, validate: parseTransferCancelledV1 })
  publish.register({ event: ValuationPostedV1, validate: parseValuationPostedV1 })
  publish.register({ event: DeliveryRequestedV1, validate: parseDeliveryRequestedV1 })
  publish.register({ event: LowStockV1, validate: parseLowStockV1 })
  publish.register({ event: ReorderSuggestedV1, validate: parseReorderSuggestedV1 })
  publish.register({ event: SubcontractChangedV1, validate: parseSubcontractChangedV1 })
}
