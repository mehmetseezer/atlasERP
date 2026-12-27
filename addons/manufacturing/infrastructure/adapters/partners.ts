/** contacts sözleşmesi: fasoncu cari. */
import { AuthorizationError, NotFoundError, __ } from '@atlas/kernel'
import { allow, deny, type ExtensionRegistry, type QueryBus } from '@atlas/sdk'
import { GetPartner, PartnerDeleteCheck, PartnerMergeCheck } from '@atlas/addon-contacts/contracts'
import type { Partners } from '../../application/ports.ts'
import type { ManufacturingTables } from '../../application/tables.ts'

export const partners = (bus: () => QueryBus): Partners => ({
  async find(id) {
    try {
      const p = await bus().ask(GetPartner, { id })
      return { id: p.id, code: p.code, name: p.name, isSupplier: p.roles.includes('supplier') }
    } catch (error) {
      if (error instanceof NotFoundError) return undefined
      if (error instanceof AuthorizationError) throw new AuthorizationError(__('Fason işlemleri için rolünüzde "contacts.partner.read" izni de olmalı.'), { cause: error })
      throw error
    }
  },
})

/** İş merkezinin fasoncusu silinemez ve başka cariyle birleştirilemez. */
export function registerPartnerChecks(extensions: ExtensionRegistry, t: ManufacturingTables): void {
  const check = async ({ partnerId }: { readonly partnerId: string }) => {
    const [center] = await t.workcenters.find({ supplier_id: partnerId })
    return center ? deny(__('Cari "{name}" iş merkezinin fasoncusu; önce iş merkezinden kaldırın.', { name: center.name })) : allow
  }
  extensions.decide(PartnerDeleteCheck, check)
  extensions.decide(PartnerMergeCheck, check)
}
