import type { PublisherRegistry } from "@atlas/sdk";
import {
  CompanyUpdatedV1,
  UserDeactivatedV1,
  parseCompanyUpdatedV1,
  parseUserDeactivatedV1,
} from "../../contracts/index.ts";

export function registerPublishers(publish: PublisherRegistry): void {
  publish.register({
    event: CompanyUpdatedV1,
    validate: parseCompanyUpdatedV1,
  });
  publish.register({
    event: UserDeactivatedV1,
    validate: parseUserDeactivatedV1,
  });
}
