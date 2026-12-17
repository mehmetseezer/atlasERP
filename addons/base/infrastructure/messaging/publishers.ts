import type { PublisherRegistry } from '@atlas/sdk'
import {
  CompanyUpdatedV1,
  CurrencyRatesImportedV1,
  UserDeactivatedV1,
  parseCompanyUpdatedV1,
  parseCurrencyRatesImportedV1,
  parseUserDeactivatedV1,
} from '../../contracts/index.ts'

export function registerPublishers(publish: PublisherRegistry): void {
  publish.register({
    event: CompanyUpdatedV1,
    validate: parseCompanyUpdatedV1,
  })
  publish.register({
    event: UserDeactivatedV1,
    validate: parseUserDeactivatedV1,
  })
  publish.register({
    event: CurrencyRatesImportedV1,
    validate: parseCurrencyRatesImportedV1,
  })
}
