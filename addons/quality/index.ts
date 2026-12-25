/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. Üreten: atlas module:new */
import { defineModule, type QueryBus } from '@atlas/sdk'
import { qualityTables } from './infrastructure/tables.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerRoutes } from './presentation/http/routes.ts'
import { getSettings, updateSettings } from './application/settings.ts'
import { ncrTypeCommandHandlers, ncrTypeQueryHandlers } from './application/ncr-type.ts'
import { aqlTableCommandHandlers, aqlTableQueryHandlers } from './application/aql-table.ts'
import { instrumentCommandHandlers, instrumentQueryHandlers } from './application/instrument.ts'
import { instrumentRefs } from './infrastructure/adapters/instrument-refs.ts'
import { instrumentLinkQueryHandlers } from './application/instrument-links.ts'
import { instrumentLinks } from './infrastructure/adapters/instrument-links.ts'
import { instrumentReportQueryHandlers } from './application/instrument-reports.ts'
import { instrumentReminderCommandHandlers, instrumentReminders } from './application/instrument-reminders.ts'
import { instrumentExtraQueryHandlers } from './application/instrument-extras.ts'
import { planCommandHandlers, planQueryHandlers } from './application/plan.ts'
import { planRefs } from './infrastructure/adapters/plan-refs.ts'
import { planLinkQueryHandlers } from './application/plan-links.ts'
import { planLinks } from './infrastructure/adapters/plan-links.ts'
import { planReportQueryHandlers } from './application/plan-reports.ts'
import { PlanPanel } from './contracts/plan.ts'
import { planExtraQueryHandlers } from './application/plan-extras.ts'
import { InspectionSequence, inspectionCommandHandlers, inspectionQueryHandlers } from './application/inspection.ts'
import { inspectionRefs } from './infrastructure/adapters/inspection-refs.ts'
import { inspectionLinkQueryHandlers } from './application/inspection-links.ts'
import { inspectionLinks } from './infrastructure/adapters/inspection-links.ts'
import { inspectionPanelQueryHandlers } from './application/inspection-panels.ts'
import { registerInspectionPanels } from './infrastructure/adapters/inspection-panels.ts'
import { inspectionReportQueryHandlers } from './application/inspection-reports.ts'
import { InspectionPanel } from './contracts/inspection.ts'
import { InspectionPassedV1, parseInspectionPassedV1 } from './contracts/events/inspection-passed.v1.ts'
import { InspectionFailedV1, parseInspectionFailedV1 } from './contracts/events/inspection-failed.v1.ts'
import { inspectionExtraQueryHandlers } from './application/inspection-extras.ts'
import { CapaSequence, capaCommandHandlers, capaQueryHandlers } from './application/capa.ts'
import { capaRefs } from './infrastructure/adapters/capa-refs.ts'
import { capaLinkQueryHandlers } from './application/capa-links.ts'
import { capaLinks } from './infrastructure/adapters/capa-links.ts'
import { capaReportQueryHandlers } from './application/capa-reports.ts'
import { CapaPanel } from './contracts/capa.ts'
import { CapaClosedV1, parseCapaClosedV1 } from './contracts/events/capa-closed.v1.ts'
import { capaReminderCommandHandlers, capaReminders } from './application/capa-reminders.ts'
import { capaExtraQueryHandlers } from './application/capa-extras.ts'
import { capaActionCommandHandlers, capaActionQueryHandlers } from './application/capa-action.ts'
import { capaActionRefs } from './infrastructure/adapters/capa-action-refs.ts'
import { capaActionLinkQueryHandlers } from './application/capa-action-links.ts'
import { capaActionLinks } from './infrastructure/adapters/capa-action-links.ts'
import { capaActionPanelQueryHandlers } from './application/capa-action-panels.ts'
import { registerCapaActionPanels } from './infrastructure/adapters/capa-action-panels.ts'
import { capaActionReportQueryHandlers } from './application/capa-action-reports.ts'
import { capaActionReminderCommandHandlers, capaActionReminders } from './application/capa-action-reminders.ts'
import { capaActionExtraQueryHandlers } from './application/capa-action-extras.ts'
import { NcrSequence, ncrCommandHandlers, ncrQueryHandlers } from './application/ncr.ts'
import { ncrRefs } from './infrastructure/adapters/ncr-refs.ts'
import { ncrLinkQueryHandlers } from './application/ncr-links.ts'
import { ncrLinks } from './infrastructure/adapters/ncr-links.ts'
import { ncrPanelQueryHandlers } from './application/ncr-panels.ts'
import { registerNcrPanels } from './infrastructure/adapters/ncr-panels.ts'
import { ncrReportQueryHandlers } from './application/ncr-reports.ts'
import { NcrOpenedV1, parseNcrOpenedV1 } from './contracts/events/ncr-opened.v1.ts'
import { ncrExtraQueryHandlers } from './application/ncr-extras.ts'
// atlas:imports

let queryBus: QueryBus | undefined

export default defineModule({
  register(ctx) {
    // Başka modüllerin kayıtları sorguyla okunur; sorgu yolu boot'ta bağlanır.
    const bus = () => {
      if (!queryBus) throw new Error('quality modülü henüz hazır değil')
      return queryBus
    }
    const t = qualityTables(ctx.data)
    registerPermissions(ctx.permissions)
    const commands: unknown[] = [
      updateSettings(t.settings),
      ...ncrTypeCommandHandlers(t.ncrTypes),
      ...aqlTableCommandHandlers(t.aqlTables, t.aqlTableLines),
      ...instrumentCommandHandlers(t.instruments, instrumentRefs(bus)),
      ...instrumentReminderCommandHandlers(t.instruments),
      ...planCommandHandlers(t.plans, t.planLines, planRefs(t, bus)),
      ...inspectionCommandHandlers(t.inspections, inspectionRefs(t, bus)),
      ...capaCommandHandlers(t.capas, capaRefs(bus)),
      ...capaReminderCommandHandlers(t.capas),
      ...capaActionCommandHandlers(t.capaActions, capaActionRefs(t, bus)),
      ...capaActionReminderCommandHandlers(t.capaActions),
      ...ncrCommandHandlers(t.ncrs, ncrRefs(t, bus)),
      // atlas:commands
    ]
    const queries: unknown[] = [
      getSettings(t.settings),
      ...ncrTypeQueryHandlers(t.ncrTypes),
      ...aqlTableQueryHandlers(t.aqlTables, t.aqlTableLines),
      ...instrumentQueryHandlers(t.instruments),
      ...instrumentLinkQueryHandlers(instrumentLinks(bus)),
      ...instrumentReportQueryHandlers(t.instruments),
      ...instrumentExtraQueryHandlers(t.instruments),
      ...planQueryHandlers(t.plans, t.planLines),
      ...planLinkQueryHandlers(planLinks(bus)),
      ...planReportQueryHandlers(t.plans),
      ...planExtraQueryHandlers(t.plans),
      ...inspectionQueryHandlers(t.inspections),
      ...inspectionLinkQueryHandlers(inspectionLinks(bus)),
      ...inspectionPanelQueryHandlers(t.inspections),
      ...inspectionReportQueryHandlers(t.inspections),
      ...inspectionExtraQueryHandlers(t.inspections),
      ...capaQueryHandlers(t.capas),
      ...capaLinkQueryHandlers(capaLinks(bus)),
      ...capaReportQueryHandlers(t.capas),
      ...capaExtraQueryHandlers(t.capas),
      ...capaActionQueryHandlers(t.capaActions),
      ...capaActionLinkQueryHandlers(capaActionLinks(bus)),
      ...capaActionPanelQueryHandlers(t.capaActions),
      ...capaActionReportQueryHandlers(t.capaActions),
      ...capaActionExtraQueryHandlers(t.capaActions),
      ...ncrQueryHandlers(t.ncrs),
      ...ncrLinkQueryHandlers(ncrLinks(bus)),
      ...ncrPanelQueryHandlers(t.ncrs),
      ...ncrReportQueryHandlers(t.ncrs),
      ...ncrExtraQueryHandlers(t.ncrs),
      // atlas:queries
    ]
    for (const handler of commands) ctx.commands.register(handler as never)
    for (const handler of queries) ctx.queries.register(handler as never)
    ctx.jobs.register(instrumentReminders.job as never)
    ctx.jobs.schedule(instrumentReminders.schedule(process.env.ATLAS_QUALITY_INSTRUMENT_REMINDERS_CRON || '0 8 * * *'))
    ctx.extensions.declare(PlanPanel)
    ctx.customFields.target({ type: 'quality.plan', label: 'Kontrol planı' })
    ctx.sequences.define(InspectionSequence)
    ctx.extensions.declare(InspectionPanel)
    registerInspectionPanels(ctx.extensions)
    ctx.events.publish.register({ event: InspectionPassedV1, validate: parseInspectionPassedV1 })
    ctx.events.publish.register({ event: InspectionFailedV1, validate: parseInspectionFailedV1 })
    ctx.customFields.target({ type: 'quality.inspection', label: 'Muayene' })
    ctx.sequences.define(CapaSequence)
    ctx.extensions.declare(CapaPanel)
    ctx.events.publish.register({ event: CapaClosedV1, validate: parseCapaClosedV1 })
    ctx.customFields.target({ type: 'quality.capa', label: 'DÖF' })
    ctx.jobs.register(capaReminders.job as never)
    ctx.jobs.schedule(capaReminders.schedule(process.env.ATLAS_QUALITY_CAPA_REMINDERS_CRON || '0 8 * * *'))
    registerCapaActionPanels(ctx.extensions)
    ctx.jobs.register(capaActionReminders.job as never)
    ctx.jobs.schedule(capaActionReminders.schedule(process.env.ATLAS_QUALITY_CAPA_ACTION_REMINDERS_CRON || '0 8 * * *'))
    ctx.sequences.define(NcrSequence)
    registerNcrPanels(ctx.extensions)
    ctx.events.publish.register({ event: NcrOpenedV1, validate: parseNcrOpenedV1 })
    ctx.customFields.target({ type: 'quality.ncr', label: 'Uygunsuzluk' })
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
    void t
  },
  boot(ctx) {
    queryBus = ctx.queries
    ctx.logger.info('quality modülü hazır')
  },
})
