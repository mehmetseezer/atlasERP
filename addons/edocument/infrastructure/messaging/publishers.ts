import type { PublisherRegistry } from '@atlas/sdk'
import {
  DocumentDeliveredV1,
  DocumentFailedV1,
  DocumentRejectedV1,
  DocumentSentV1,
  parseEDocumentEventV1,
  parseEDocumentReasonV1,
} from '../../contracts/index.ts'

export function registerPublishers(publish: PublisherRegistry): void {
  publish.register({ event: DocumentSentV1, validate: parseEDocumentEventV1 })
  publish.register({ event: DocumentDeliveredV1, validate: parseEDocumentEventV1 })
  publish.register({ event: DocumentRejectedV1, validate: parseEDocumentReasonV1 })
  publish.register({ event: DocumentFailedV1, validate: parseEDocumentReasonV1 })
}
