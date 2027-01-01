/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. */
import { customFieldCommandHandlers, customFieldQueryHandlers } from './application/custom-fields.ts'
import { defineModule } from '@atlas/sdk'
import { baseTables } from './infrastructure/identity/tables.ts'
import { masterDataTables } from './infrastructure/master-data/tables.ts'
import { financeTables } from './infrastructure/finance/tables.ts'
import { TcmbRateSource } from './infrastructure/finance/tcmb.ts'
import { BaseIdentityProvider } from './infrastructure/identity/provider.ts'
import { registerPublishers } from './infrastructure/messaging/publishers.ts'
import { registerPermissions } from './registration/permissions.ts'
import { logoHandlers } from './application/logo.ts'
import { createCompanyHandler, updateCompanyHandler } from './application/commands/companies.ts'
import {
  createUserHandler,
  setUserPasswordHandler,
  setUserRolesHandler,
  updateUserHandler,
} from './application/commands/users.ts'
import { createRoleHandler, updateRoleHandler } from './application/commands/roles.ts'
import { accessHandlers } from './application/access.ts'
import { businessRoleHandlers } from './application/business-roles.ts'
import { setupInstallationHandler } from './application/commands/setup.ts'
import { queryHandlers } from './application/queries/index.ts'
import { masterDataCommandHandlers, masterDataQueryHandlers, type MasterDataDeps } from './application/master-data.ts'
import type { BaseDeps } from './application/service.ts'
import {
  financeCommandHandlers,
  financeJobs,
  financeQueryHandlers,
  seedFinanceDefaults,
  type FinanceDeps,
} from './application/finance.ts'
import { APPROVAL_SEQUENCE, systemCommandHandlers, systemQueryHandlers, type SettingRow } from './application/system.ts'
import type { UserRow } from './application/ports/identity-store.ts'
import {
  approvalCommandHandlers,
  approvalQueryHandlers,
  type ApprovalActionRow,
  type ApprovalDeps,
  type ApprovalRequestApproverRow,
  type ApprovalRequestRow,
  type ApprovalRuleRow,
  type ApprovalRuleStepRow,
} from './application/approval.ts'
import { delegationHandlers, type DelegationRow } from './application/delegation.ts'
import { isAssignable } from './domain/access.ts'
import { registerRoutes } from './presentation/http/routes.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerWidgets } from './registration/widgets.ts'

export default defineModule({
  register(ctx) {
    const t = baseTables(ctx.data)
    const provider = new BaseIdentityProvider(t)
    const finance: FinanceDeps = { f: financeTables(ctx.data) }
    const deps: BaseDeps = {
      t,
      provider,
      credentials: ctx.identity.provide(provider),
      // Yeni şirkete varsayılan KDV oranları ve ödeme koşulları yüklenir.
      companyCreated: (companyId, handlerCtx) => seedFinanceDefaults(finance, companyId, handlerCtx),
    }

    registerPermissions(ctx.permissions)
    registerPublishers(ctx.events.publish)
    const logo = logoHandlers(deps)
    for (const handler of [
      setupInstallationHandler(deps),
      createCompanyHandler(deps),
      updateCompanyHandler(deps),
      ...logo.commands,
      createUserHandler(deps),
      updateUserHandler(deps),
      setUserPasswordHandler(deps),
      setUserRolesHandler(deps),
      createRoleHandler(deps),
      updateRoleHandler(deps),
    ]) {
      ctx.commands.register(handler as never)
    }
    for (const handler of [...queryHandlers(deps), ...logo.queries]) ctx.queries.register(handler as never)
    const business = businessRoleHandlers(deps, () => ctx.permissions.list().map((p) => p.name))
    ctx.queries.register(business.list)
    ctx.commands.register(business.add)
    ctx.queries.register(business.gaps)
    ctx.commands.register(business.complete)
    const moduleNames = async () =>
      new Map((await ctx.administration.access().modules.list()).map((m) => [m.id, m.name]))
    const access = accessHandlers({ ...deps, permissions: () => ctx.permissions.list(), moduleNames })
    for (const handler of access.queries) ctx.queries.register(handler as never)
    for (const handler of access.commands) ctx.commands.register(handler as never)

    const master: MasterDataDeps = { m: masterDataTables(ctx.data) }
    for (const handler of masterDataCommandHandlers(master)) ctx.commands.register(handler as never)
    for (const handler of masterDataQueryHandlers(master)) ctx.queries.register(handler as never)

    for (const handler of financeCommandHandlers(finance)) ctx.commands.register(handler as never)
    for (const handler of financeQueryHandlers(finance)) ctx.queries.register(handler as never)
    // TCMB kurları iş günlerinde 15:45'te alınır (bülten 15:30'da yayımlanır); saat ATLAS_TCMB_CRON ile değişir.
    const rates = financeJobs(
      new TcmbRateSource(process.env.ATLAS_TCMB_BASE_URL ? { baseUrl: process.env.ATLAS_TCMB_BASE_URL } : {})
    )
    for (const job of rates.jobs) ctx.jobs.register(job as never)
    ctx.jobs.schedule(rates.schedule(process.env.ATLAS_TCMB_CRON || '45 15 * * 1-5'))
    const system = {
      admin: () => ctx.administration.access(),
      settings: ctx.data.table<SettingRow>('base_settings'),
      users: ctx.data.table<UserRow>('base_users'),
      f: finance.f,
    }
    for (const handler of systemCommandHandlers(system)) ctx.commands.register(handler as never)
    for (const handler of systemQueryHandlers(system)) ctx.queries.register(handler as never)
    ctx.sequences.define(APPROVAL_SEQUENCE)
    for (const handler of customFieldCommandHandlers(system)) ctx.commands.register(handler as never)
    for (const handler of customFieldQueryHandlers(system)) ctx.queries.register(handler as never)

    const approval: ApprovalDeps = {
      rules: ctx.data.table<ApprovalRuleRow>('base_approval_rules'),
      ruleSteps: ctx.data.table<ApprovalRuleStepRow>('base_approval_rule_steps'),
      requests: ctx.data.table<ApprovalRequestRow>('base_approval_requests'),
      approvers: ctx.data.table<ApprovalRequestApproverRow>('base_approval_request_approvers'),
      actions: ctx.data.table<ApprovalActionRow>('base_approval_actions'),
      delegations: ctx.data.table<DelegationRow>('base_delegations'),
      users: t.users,
      userCompanies: t.userCompanies,
      roles: t.roles,
      userRoles: t.userRoles,
      permissionsOf: (userId, companyId) => provider.permissionsOf(userId, companyId),
    }
    for (const handler of approvalCommandHandlers(approval)) ctx.commands.register(handler as never)
    for (const handler of approvalQueryHandlers(approval)) ctx.queries.register(handler as never)
    const delegation = delegationHandlers(approval)
    for (const handler of delegation.commands) ctx.commands.register(handler as never)
    for (const handler of delegation.queries) ctx.queries.register(handler as never)

    registerRoutes(ctx.http, { permissions: () => ctx.permissions.list().filter((p) => isAssignable(p.name)), moduleNames })
    registerNavigation(ctx.navigation)
    registerWidgets(ctx.widgets)
  },
  boot(ctx) {
    ctx.logger.info('base modülü hazır')
  },
})
