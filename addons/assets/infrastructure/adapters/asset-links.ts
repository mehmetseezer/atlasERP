/** Sabit kıymetler: bağlı kayıtlar kendi modüllerinin sorgularıyla okunur (üreten: atlas make:entity). */
import { AuthorizationError, NotFoundError, __, dateText, numberLocale } from '@atlas/kernel'
import type { QueryBus } from '@atlas/sdk'
import { ListUsers as BaseListUsers } from '@atlas/addon-base/contracts'
import { GetVendorBill as FinanceGetVendorBill, ListVendorBills as FinanceListVendorBills } from '@atlas/addon-finance/contracts'
import type { AssetLinks } from '../../application/asset-links.ts'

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

export const assetLinks = (bus: () => QueryBus): AssetLinks => ({
  choices: {
    baseUser: async () =>
      (await bus().ask(BaseListUsers, {})).map((d) => ({ value: d.id, label: d.name || d.id })),
    financeVendorBill: async () =>
      (await bus().ask(FinanceListVendorBills, {})).map((d) => ({ value: d.id, label: [d.number, d.partnerName].filter(Boolean).join(' · ') || d.id })),
  },
  async linked(row) {
    const out: Array<{ label: string; value: string }> = []
    const vendorBillId = row.vendor_bill_id
    if (vendorBillId) {
      const d = await optional(() => bus().ask(FinanceGetVendorBill, { id: vendorBillId }))
      if (d) out.push({ label: __('Tedarikçi'), value: text(d.partnerName) })
    }
    return out
  },
})
