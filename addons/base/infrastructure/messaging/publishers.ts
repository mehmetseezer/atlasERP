import type { PublisherRegistry } from '@atlas/sdk'
import {
  ApprovalGrantedV1,
  ApprovalRejectedV1,
  ApprovalRequestedV1,
  ApprovalWithdrawnV1,
  parseApprovalGrantedV1,
  parseApprovalRejectedV1,
  parseApprovalRequestedV1,
  parseApprovalWithdrawnV1,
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
  publish.register({ event: ApprovalRequestedV1, validate: parseApprovalRequestedV1 })
  publish.register({ event: ApprovalGrantedV1, validate: parseApprovalGrantedV1 })
  publish.register({ event: ApprovalRejectedV1, validate: parseApprovalRejectedV1 })
  publish.register({ event: ApprovalWithdrawnV1, validate: parseApprovalWithdrawnV1 })
}
