import type { PublisherRegistry } from '@atlas/sdk'
import {
  PartnerAnonymizedV1,
  PartnerCreatedV1,
  PartnerRiskChangedV1,
  PartnersMergedV1,
  PartnerUpdatedV1,
  parsePartnerAnonymizedV1,
  parsePartnerCreatedV1,
  parsePartnerRiskChangedV1,
  parsePartnersMergedV1,
  parsePartnerUpdatedV1,
} from '../../contracts/index.ts'

export function registerPublishers(publish: PublisherRegistry): void {
  publish.register({ event: PartnerCreatedV1, validate: parsePartnerCreatedV1 })
  publish.register({ event: PartnerUpdatedV1, validate: parsePartnerUpdatedV1 })
  publish.register({ event: PartnerRiskChangedV1, validate: parsePartnerRiskChangedV1 })
  publish.register({ event: PartnersMergedV1, validate: parsePartnersMergedV1 })
  publish.register({ event: PartnerAnonymizedV1, validate: parsePartnerAnonymizedV1 })
}
