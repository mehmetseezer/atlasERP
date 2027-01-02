/**
 * payroll sözleşmeleri (Mimari Kitapçık 4.4: yalnızca adapters/ içinden; isteğe bağlı bağımlılık): dönem kontrolü,
 * bordro dönemi ve çıkış hesabı ekranında muhasebe kaydı paneli, olayların çözülmesi (ADR-0032, ADR-0034).
 */
import { AuthorizationError, __, dateText } from '@atlas/kernel'
import { allow, deny, type EventDefinition, type ExtensionRegistry } from '@atlas/sdk'
import {
  CanPostPayrollOnDate,
  PayrollPeriodPanel,
  PayrollPostedV1,
  PayrollReversedV1,
  PeriodSteps,
  parsePayrollPostedV1,
  parsePayrollReversedV1,
  SeveranceProvisionPanel,
  SeveranceProvisionPostedV1,
  SeveranceProvisionReversedV1,
  parseSeveranceProvisionPostedV1,
  parseSeveranceProvisionReversedV1,
  TerminationCalculatedV1,
  TerminationPanel,
  TerminationReversedV1,
  parseTerminationCalculatedV1,
  parseTerminationReversedV1,
} from '@atlas/addon-payroll/contracts'
import { GetTaxCalendar, IsPeriodOpen } from '../../contracts/index.ts'
import type { SourceEventReader } from './reader.ts'
import { sourceEntries, type PanelView } from './panels.ts'

const TYPE = 'payroll_period'
const TERMINATION = 'termination'
const PROVISION = 'severance_provision'

export function registerPayrollExtensions(extensions: ExtensionRegistry, view: PanelView): void {
  extensions.decide(CanPostPayrollOnDate, async ({ date }, ctx) => {
    const check = await ctx.queries.ask(IsPeriodOpen, { date, module: 'payroll' })
    return check.open ? allow : deny(check.reason)
  })
  // Ayın muhtasar ve prim hizmet beyannamesi; takip başlatılmamışsa bordro yalnızca son günü hatırlatır.
  extensions.provide(PeriodSteps, async ({ month }, ctx) => {
    try {
      const { started, rows } = await ctx.queries.ask(GetTaxCalendar, { year: Number(month.slice(0, 4)) })
      const filing = started ? rows.find((r) => r.kind === 'withholding' && r.from.slice(0, 7) <= month && r.to.slice(0, 7) >= month) : undefined
      if (!filing) return []
      const done = filing.state === 'filed' || filing.state === 'none'
      return [
        {
          key: 'declaration',
          state: done ? ('done' as const) : filing.state === 'late' ? ('late' as const) : ('todo' as const),
          title: __('Muhtasar ve prim hizmet beyannamesini verin'),
          detail: done ? '' : __('Son gün {date}', { date: dateText(filing.dueDate) }),
          href: done ? '' : `/accounting/tax-calendar/${filing.id}`,
          action: done ? '' : __('Beyannameyi aç'),
        },
      ]
    } catch (error) {
      if (error instanceof AuthorizationError) return []
      throw error
    }
  })
  extensions.panel(PayrollPeriodPanel, {
    id: 'payroll-entries',
    title: 'Muhasebe kaydı',
    template: 'accounting::panels/entries',
    permission: 'accounting.entry.read',
    async load({ periodId, status }, ctx) {
      const { entries, events } = await sourceEntries(ctx.queries, { module: 'payroll', type: TYPE, id: periodId })
      // Geri alınan dönemde de asıl fiş ve ters kaydı görünür.
      return status === 'posted' || entries.length || events.length ? view(entries, events) : undefined
    },
  })
  extensions.panel(TerminationPanel, {
    id: 'termination-entries',
    title: 'Muhasebe kaydı',
    template: 'accounting::panels/entries',
    permission: 'accounting.entry.read',
    async load({ terminationId: id, status }, ctx) {
      const { entries, events } = await sourceEntries(ctx.queries, { module: 'payroll', type: TERMINATION, id })
      return status === 'approved' || entries.length || events.length ? view(entries, events) : undefined
    },
  })
  extensions.panel(SeveranceProvisionPanel, {
    id: 'severance-provision-entries',
    title: 'Muhasebe kaydı',
    template: 'accounting::panels/entries',
    permission: 'accounting.entry.read',
    async load({ provisionId: id }, ctx) {
      const { entries, events } = await sourceEntries(ctx.queries, { module: 'payroll', type: PROVISION, id })
      return entries.length || events.length ? view(entries, events) : undefined
    },
  })
}

export const PAYROLL_READERS: readonly SourceEventReader[] = [
  [
    PayrollPostedV1 as EventDefinition<unknown>,
    (raw) => {
      const payload = parsePayrollPostedV1(raw)
      const { periodId: id, number: no, date } = payload
      return { kind: 'payroll', payload, source: { type: TYPE, id, no, date } }
    },
  ],
  [
    PayrollReversedV1 as EventDefinition<unknown>,
    (raw) => {
      const { periodId: id, number: no, date, reason } = parsePayrollReversedV1(raw)
      return { kind: 'cancelled', reason, source: { type: TYPE, id, no, date: date ?? '' } }
    },
  ],
  [
    TerminationCalculatedV1 as EventDefinition<unknown>,
    (raw) => {
      const payload = parseTerminationCalculatedV1(raw)
      const { terminationId: id, number: no, lastDay: date } = payload
      return { kind: 'termination', payload, source: { type: TERMINATION, id, no, date } }
    },
  ],
  [
    TerminationReversedV1 as EventDefinition<unknown>,
    (raw) => {
      const { terminationId: id, number: no, lastDay: date, reason } = parseTerminationReversedV1(raw)
      return { kind: 'cancelled', reason, source: { type: TERMINATION, id, no, date } }
    },
  ],
  [
    SeveranceProvisionPostedV1 as EventDefinition<unknown>,
    (raw) => {
      const payload = parseSeveranceProvisionPostedV1(raw)
      const { provisionId: id, number: no, date } = payload
      return { kind: 'severance_provision', payload, source: { type: PROVISION, id, no, date } }
    },
  ],
  [
    SeveranceProvisionReversedV1 as EventDefinition<unknown>,
    (raw) => {
      const { provisionId: id, number: no, date, reason } = parseSeveranceProvisionReversedV1(raw)
      return { kind: 'cancelled', reason, source: { type: PROVISION, id, no, date } }
    },
  ],
]
