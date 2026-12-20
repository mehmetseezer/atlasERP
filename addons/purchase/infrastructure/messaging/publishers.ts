import type { PublisherRegistry } from '@atlas/sdk'
import {
  PurchaseOrderCancelledV1,
  PurchaseOrderConfirmedV1,
  parsePurchaseOrderConfirmedV1,
  parsePurchaseOrderRefV1,
} from '../../contracts/index.ts'

export function registerPublishers(publish: PublisherRegistry): void {
  publish.register({ event: PurchaseOrderConfirmedV1, validate: parsePurchaseOrderConfirmedV1 })
  publish.register({ event: PurchaseOrderCancelledV1, validate: parsePurchaseOrderRefV1 })
}
