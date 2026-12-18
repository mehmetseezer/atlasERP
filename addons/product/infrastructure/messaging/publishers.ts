import type { PublisherRegistry } from '@atlas/sdk'
import {
  LifecycleChangedV1,
  PriceChangedV1,
  ProductCreatedV1,
  ProductUpdatedV1,
  parseLifecycleChangedV1,
  parsePriceChangedV1,
  parseProductCreatedV1,
  parseProductUpdatedV1,
} from '../../contracts/index.ts'

export function registerPublishers(publish: PublisherRegistry): void {
  publish.register({ event: ProductCreatedV1, validate: parseProductCreatedV1 })
  publish.register({ event: ProductUpdatedV1, validate: parseProductUpdatedV1 })
  publish.register({ event: PriceChangedV1, validate: parsePriceChangedV1 })
  publish.register({ event: LifecycleChangedV1, validate: parseLifecycleChangedV1 })
}
