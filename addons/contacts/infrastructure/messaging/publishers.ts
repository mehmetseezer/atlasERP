import type { PublisherRegistry } from '@atlas/sdk'
import {
  PartnerCreatedV1,
  PartnerUpdatedV1,
  parsePartnerCreatedV1,
  parsePartnerUpdatedV1,
} from '../../contracts/index.ts'

export function registerPublishers(publish: PublisherRegistry): void {
  publish.register({ event: PartnerCreatedV1, validate: parsePartnerCreatedV1 })
  publish.register({ event: PartnerUpdatedV1, validate: parsePartnerUpdatedV1 })
}
