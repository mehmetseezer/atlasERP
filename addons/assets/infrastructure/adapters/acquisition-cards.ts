/** Bekleyen edinimin kart işleri: kart komutları modülün kendi komut yolundan geçer, izinleri ve kuralları aynıdır. */
import { Money, ValidationError } from '@atlas/kernel'
import type { CommandBus, QueryBus } from '@atlas/sdk'
import type { AcquisitionCards } from '../../application/pending-acquisition.ts'
import { CreateAsset, GetAsset, UpdateAsset, type AssetInput } from '../../contracts/index.ts'
import { CURRENCY } from '../../domain/depreciation.ts'

export const acquisitionCards = (commands: () => CommandBus, queries: () => QueryBus): AcquisitionCards => ({
  async addTo(assetId, record) {
    const asset = await queries().ask(GetAsset, { id: assetId })
    if (asset.status !== 'draft')
      throw new ValidationError('Geçersiz girdi', [{ path: 'assetId', message: 'tutar yalnızca taslak karta eklenir' }])
    // Boş (null) alanlar girdi biçiminde yer almaz.
    const { id, version, status: _s, createdAt: _c, updatedAt: _u, ...fields } = asset
    const input = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== null)) as unknown as AssetInput
    await commands().dispatch(UpdateAsset, {
      ...input,
      acquisitionCost: Money.parse(asset.acquisitionCost, CURRENCY).add(Money.parse(record.amount, CURRENCY)).toDecimalString(),
      id,
      version,
    })
  },
  async open(card, record) {
    const asset = await commands().dispatch(CreateAsset, {
      code: card.code,
      name: card.name,
      classId: card.classId,
      acquisitionDate: record.invoiceDate,
      acquisitionCost: card.cost,
      salvageValue: '0',
      vendorBillId: record.vendorBillId,
    })
    return asset.id
  },
})
