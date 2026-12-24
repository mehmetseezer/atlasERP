/** Cari sözleşmeleri (Mimari Kitapçık 4.4: yalnızca adapters/ içinden). */
import { AuthorizationError, NotFoundError } from '@atlas/kernel'
import { allow, deny, type ExtensionRegistry, type QueryBus } from '@atlas/sdk'
import { GetPartner, ListPartnerGroups, ListPartners, PartnerDeleteCheck, PartnerMergeCheck } from '@atlas/addon-contacts/contracts'
import type { Partners } from '../../application/ports/catalog.ts'
import type { AccountingTables } from '../../application/tables.ts'

export function contactsPartners(bus: () => QueryBus): Partners {
  return {
    async get(id) {
      try {
        const p = await bus().ask(GetPartner, { id })
        return { id: p.id, code: p.code, name: p.name, isActive: p.isActive, countryCode: p.countryCode, roles: p.roles, groupId: p.groupId }
      } catch (error) {
        if (error instanceof NotFoundError) return undefined
        throw error
      }
    },
    async list() {
      try {
        return (await bus().ask(ListPartners, {})).map((p) => ({ id: p.id, code: p.code, name: p.name }))
      } catch (error) {
        if (error instanceof AuthorizationError) return []
        throw error
      }
    },
    groups: async () =>
      (await bus().ask(ListPartnerGroups, {})).map((g) => ({ id: g.id, name: g.name, parentId: g.parentId })),
  }
}

/** Fişte geçen cari silinemez; taslak fişte geçen cari birleştirilemez. */
export function registerPartnerChecks(extensions: ExtensionRegistry, t: AccountingTables): void {
  extensions.decide(PartnerDeleteCheck, async ({ partnerId }) =>
    (await t.lines.count({ partner_id: partnerId }))
      ? deny('Cari muhasebe fişlerinde kullanılıyor; silmek yerine pasife alın.')
      : allow
  )
  extensions.decide(PartnerMergeCheck, async ({ partnerId }) =>
    (await t.lines.count({ partner_id: partnerId, is_posted: 0 }))
      ? deny('Birleşecek cari taslak muhasebe fişlerinde geçiyor. Önce fişleri kesinleştirin veya silin.')
      : allow
  )
}
