import type { PublisherRegistry } from '@atlas/sdk'
import {
  InvoiceCancelledV1,
  InvoicePostedV1,
  parseInvoiceCancelledV1,
  parseInvoicePostedV1,
} from '../../contracts/index.ts'

export function registerPublishers(publish: PublisherRegistry): void {
  publish.register({ event: InvoicePostedV1, validate: parseInvoicePostedV1 })
  publish.register({ event: InvoiceCancelledV1, validate: parseInvoiceCancelledV1 })
}
