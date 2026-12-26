/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. */
import { defineModule, type QueryBus } from '@atlas/sdk'
import { contactsTables } from './infrastructure/tables.ts'
import { registerPublishers } from './infrastructure/messaging/publishers.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerWidgets } from './registration/widgets.ts'
import { registerRoutes } from './presentation/http/routes.ts'
import { baseReferences } from './infrastructure/adapters/base-references.ts'
import {
  PARTNER_SEQUENCE,
  contactsCommandHandlers,
  contactsQueryHandlers,
  type ContactsDeps,
} from './application/partners.ts'
import { creditCommandHandlers, creditQueryHandlers } from './application/credit.ts'
import { transferCommandHandlers, transferQueryHandlers } from './application/transfer.ts'
import { workspaceQueryHandlers } from './application/workspace.ts'
import { settingsCommandHandlers, settingsQueryHandlers } from './application/settings.ts'
import { lifecycleCommandHandlers } from './application/lifecycle.ts'
import { PartnerDeleteCheck, PartnerMergeCheck, PartnerPanel } from './contracts/index.ts'
import { segmentCommandHandlers, segmentQueryHandlers } from './application/segment.ts'
import { consentCommandHandlers, consentQueryHandlers } from './application/consents.ts'
import { patchCommandHandlers } from './application/patch.ts'
// atlas:imports

let queryBus: QueryBus | undefined

export default defineModule({
  register(ctx) {
    // base ana verisi base sorgularıyla okunur; sorgu yolu boot'ta bağlanır.
    const bus = () => {
      if (!queryBus) throw new Error('contacts modülü henüz hazır değil')
      return queryBus
    }
    const deps: ContactsDeps = { t: contactsTables(ctx.data), refs: baseReferences(bus) }
    registerPermissions(ctx.permissions)
    ctx.extensions.declare(PartnerPanel)
    ctx.extensions.declare(PartnerDeleteCheck)
    ctx.extensions.declare(PartnerMergeCheck)
    ctx.customFields.target({ type: 'contacts.partner', label: 'Cari' })
    registerPublishers(ctx.events.publish)
    const commands: unknown[] = [
      ...contactsCommandHandlers(deps),
      ...creditCommandHandlers(deps),
      ...transferCommandHandlers(deps),
      ...settingsCommandHandlers(deps),
      ...lifecycleCommandHandlers(deps),
      ...segmentCommandHandlers(deps.t.segments),
      ...consentCommandHandlers(deps),
      ...patchCommandHandlers(deps),
      // atlas:commands
    ]
    const queries: unknown[] = [
      ...contactsQueryHandlers(deps),
      ...creditQueryHandlers(deps),
      ...workspaceQueryHandlers(deps),
      ...transferQueryHandlers(deps),
      ...settingsQueryHandlers(deps),
      ...segmentQueryHandlers(deps.t.segments),
      ...consentQueryHandlers(deps),
      // atlas:queries
    ]
    for (const handler of commands) ctx.commands.register(handler as never)
    for (const handler of queries) ctx.queries.register(handler as never)
    ctx.sequences.define(PARTNER_SEQUENCE)
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
    registerWidgets(ctx.widgets)
  },
  boot(ctx) {
    queryBus = ctx.queries
    ctx.logger.info('contacts modülü hazır')
  },
})
