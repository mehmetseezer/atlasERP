import type { PublisherRegistry } from '@atlas/sdk'
import {
  EntryPostedV1,
  FiscalYearClosedV1,
  PeriodLockedV1,
  PeriodReopenedV1,
  parseEntryPostedV1,
  parseFiscalYearClosedV1,
  parsePeriodLockedV1,
  parsePeriodReopenedV1,
} from '../../contracts/index.ts'

export function registerPublishers(publish: PublisherRegistry): void {
  publish.register({ event: EntryPostedV1, validate: parseEntryPostedV1 })
  publish.register({ event: PeriodLockedV1, validate: parsePeriodLockedV1 })
  publish.register({ event: PeriodReopenedV1, validate: parsePeriodReopenedV1 })
  publish.register({ event: FiscalYearClosedV1, validate: parseFiscalYearClosedV1 })
}
