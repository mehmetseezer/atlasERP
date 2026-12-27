/** Fırsatlar: bağlı kayıtlar kendi modüllerinin sorgularıyla okunur (üreten: atlas make:entity). */
import { AuthorizationError, NotFoundError, __, dateText, numberLocale } from '@atlas/kernel'
import type { QueryBus } from '@atlas/sdk'
import { GetPartner as ContactsGetPartner, ListPartnerNames as ContactsListPartnerNames } from '@atlas/addon-contacts/contracts'
import { ListUsers as BaseListUsers } from '@atlas/addon-base/contracts'
import { ListQuotations as SalesListQuotations } from '@atlas/addon-sales/contracts'
import { ListVariants as ProductListVariants } from '@atlas/addon-product/contracts'
import type { OpportunityLinks } from '../../application/opportunity-links.ts'

/** Görme izni olmayan ya da silinmiş bağlı kayıt atlanır. */
async function optional<T>(load: () => Promise<T>): Promise<T | undefined> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError || error instanceof NotFoundError) return undefined
    throw error
  }
}

function text(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'boolean') return value ? __('Evet') : __('Hayır')
  const s = String(value)
  // Ondalık değerler sözleşmelerde metindir: 1250.50
  if (/^-?\d+\.\d+$/.test(s)) return Number(s).toLocaleString(numberLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 4 })
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? dateText(s) : s
}

export const opportunityLinks = (bus: () => QueryBus): OpportunityLinks => ({
  choices: {
    contactsPartner: async () =>
      (await bus().ask(ContactsListPartnerNames, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
    baseUser: async () =>
      (await bus().ask(BaseListUsers, {})).map((d) => ({ value: d.id, label: d.name || d.id })),
    salesQuotation: async () =>
      (await bus().ask(SalesListQuotations, {})).map((d) => ({ value: d.id, label: [d.number, d.customerName].filter(Boolean).join(' · ') || d.id })),
    productVariant: async () =>
      (await bus().ask(ProductListVariants, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
  },
  async linked(row) {
    const out: Array<{ label: string; value: string }> = []
    const partnerId = row.partner_id
    if (partnerId) {
      const d = await optional(() => bus().ask(ContactsGetPartner, { id: partnerId }))
      if (d) out.push({ label: __('Telefon'), value: text(d.phone) })
    }
    return out
  },
})
