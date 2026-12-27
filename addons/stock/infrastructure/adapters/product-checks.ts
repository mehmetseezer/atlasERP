/**
 * product genişleme noktalarına stok katkısı (product iş kuralları 2, 4, 5; kabul 5): hareket
 * görmüş ürünün türü ve takip türü değişmez, ürün silinmez.
 */
import { __ } from '@atlas/kernel'
import { allow, deny, type ExtensionRegistry } from '@atlas/sdk'
import { ProductDeleteCheck, ProductTypeChangeCheck } from '@atlas/addon-product/contracts'
import type { StockTables } from '../../application/rows.ts'

async function moved(t: StockTables, variantIds: readonly string[]) {
  for (const id of variantIds) if ((await t.moves.count({ variant_id: id })) > 0) return true
  return false
}
async function inTransfers(t: StockTables, variantIds: readonly string[]) {
  for (const id of variantIds) if ((await t.transferLines.count({ variant_id: id })) > 0) return true
  return false
}

export function registerProductChecks(extensions: ExtensionRegistry, t: StockTables): void {
  extensions.decide(ProductTypeChangeCheck, async ({ variantIds, field }) =>
    (await moved(t, variantIds))
      ? deny(__('Ürün stok hareketi gördü; {field} değiştirilemez.', { field: field === 'type' ? __('ürün türü') : __('takip türü') }))
      : allow
  )
  extensions.decide(ProductDeleteCheck, async ({ variantIds }) =>
    (await moved(t, variantIds)) || (await inTransfers(t, variantIds))
      ? deny(__('Ürünün stok hareketi ya da transfer emri var; silmek yerine pasife alın.'))
      : allow
  )
}
