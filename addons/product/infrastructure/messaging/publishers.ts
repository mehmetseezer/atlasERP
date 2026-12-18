import type { PublisherRegistry } from '@atlas/sdk'
import {
  ProductCreatedV1,
  ProductUpdatedV1,
  parseProductCreatedV1,
  parseProductUpdatedV1,
} from '../../contracts/index.ts'

export function registerPublishers(publish: PublisherRegistry): void {
  publish.register({ event: ProductCreatedV1, validate: parseProductCreatedV1 })
  publish.register({ event: ProductUpdatedV1, validate: parseProductUpdatedV1 })
}
