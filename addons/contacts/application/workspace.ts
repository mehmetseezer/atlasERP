/**
 * Cariler çalışma alanı: yeni cariler, eksik bilgili cariler, riskli cariler ve mükerrer
 * şüphesi (Modül Kitapçığı contacts, "Ekranlar"). Kayıt kuralı burada da uygulanır.
 */
import type { QueryHandlerRegistration } from '@atlas/sdk'
import { GetPartnerWorkspace, type PartnerSummaryDto, type PartnerWorkspaceDto } from '../contracts/index.ts'
import { duplicateGroups, missingInfo } from '../domain/partner.ts'
import { loadSettings } from './settings.ts'
import { partnerScope, rolesOf, toSummary, type ContactsDeps } from './partners.ts'
import type { PartnerRow } from './rows.ts'

const READ = { permission: 'contacts.partner.read' } as const
const LIMIT = 10

export function workspaceQueryHandlers(deps: ContactsDeps) {
  const workspace: QueryHandlerRegistration<Record<string, never>, PartnerWorkspaceDto> = {
    query: GetPartnerWorkspace,
    access: READ,
    async handle(_input, ctx) {
      const visible = await partnerScope(ctx)
      const rows = (await deps.t.partners.find({ is_active: 1 })).filter(visible)
      const addresses = await deps.t.addresses.find({})
      const invoice = new Set(addresses.filter((a) => a.type === 'invoice').map((a) => a.partner_id))
      const city = new Map<string, string>()
      for (const a of addresses) if (a.city_code && !city.has(a.partner_id)) city.set(a.partner_id, a.city_code)
      const summary = (r: PartnerRow): PartnerSummaryDto => toSummary(r, city.get(r.id) ?? '')
      const byName = (a: PartnerRow, b: PartnerRow) => a.name.localeCompare(b.name, 'tr')

      const now = ctx.now()
      const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()
      const newThisMonth = rows
        .filter((r) => r.created_at >= monthStart)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))

      const missing = rows
        .map((r) => ({
          r,
          missing: missingInfo({
            hasInvoiceAddress: invoice.has(r.id),
            email: r.email,
            phone: r.phone,
            roles: rolesOf(r),
          }),
        }))
        .filter((x) => x.missing.length > 0)
        .sort((a, b) => byName(a.r, b.r))

      const risky = rows
        .filter((r) => r.risk_status !== 'normal')
        .sort((a, b) => (a.risk_status === b.risk_status ? byName(a, b) : a.risk_status === 'blocked' ? -1 : 1))

      const index = new Map(rows.map((r) => [r.id, r]))
      const settings = await loadSettings(deps)
      const duplicates = duplicateGroups(rows, {
        name: settings.duplicate_by_name === 1,
        phone: settings.duplicate_by_phone === 1,
        email: settings.duplicate_by_email === 1,
      }).map((g) => ({
        reason: g.reason,
        partners: g.ids.map((id) => summary(index.get(id)!)),
      }))

      return {
        total: rows.length,
        counts: {
          newThisMonth: newThisMonth.length,
          missingInfo: missing.length,
          risky: risky.length,
          duplicateSuspects: duplicates.length,
        },
        newThisMonth: newThisMonth.slice(0, LIMIT).map(summary),
        missingInfo: missing.slice(0, LIMIT).map((x) => ({ ...summary(x.r), missing: x.missing })),
        risky: risky.slice(0, LIMIT).map(summary),
        duplicateSuspects: duplicates.slice(0, LIMIT),
      }
    },
  }
  return [workspace]
}
