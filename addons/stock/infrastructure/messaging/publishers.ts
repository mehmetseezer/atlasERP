import type { PublisherRegistry } from '@atlas/sdk'
import {
  DeliveryDoneV1,
  ReceiptDoneV1,
  ReturnReceivedV1,
  TransferCancelledV1,
  ValuationPostedV1,
  parseTransferCancelledV1,
  parseTransferDoneV1,
  parseValuationPostedV1,
} from '../../contracts/index.ts'

export function registerPublishers(publish: PublisherRegistry): void {
  publish.register({ event: DeliveryDoneV1, validate: parseTransferDoneV1 })
  publish.register({ event: ReceiptDoneV1, validate: parseTransferDoneV1 })
  publish.register({ event: ReturnReceivedV1, validate: parseTransferDoneV1 })
  publish.register({ event: TransferCancelledV1, validate: parseTransferCancelledV1 })
  publish.register({ event: ValuationPostedV1, validate: parseValuationPostedV1 })
}
