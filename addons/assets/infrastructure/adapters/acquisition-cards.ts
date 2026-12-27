/** Bekleyen edinimin kart işleri: kart komutları modülün kendi komut yolundan geçer, izinleri ve kuralları aynıdır. */
import { Money, ValidationError, __ } from '@atlas/kernel'
import type { CommandBus, QueryBus } from '@atlas/sdk'
import type { AcquisitionCards } from '../../application/pending-acquisition.ts'
import { CreateAsset, CreateImprovement, GetAsset, UpdateAsset, type AssetInput } from '../../contracts/index.ts'
import { CURRENCY } from '../../domain/depreciation.ts'

export const acquisitionCards = (commands: () => CommandBus, queries: () => QueryBus): AcquisitionCards => ({
  async addTo(assetId, record) {
    const asset = await queries().ask(GetAsset, { id: assetId })
    if (asset.status === 'disposed') throw new ValidationError(__('Geçersiz girdi'), [{ path: 'assetId', message: __('elden çıkarılmış karta eklenmez') }])
    // Kullanımdaki kıymette harcama değer artışıdır (iş kuralı 5); tarihi ve ömre etkisi taslakta gözden geçirilir.
    if (asset.status !== 'draft') {
      await commands().dispatch(CreateImprovement, {
        assetId,
        happenedOn: record.invoiceDate,
        amount: record.amount,
        description: (record.description || `${record.invoiceNo} faturası`).slice(0, 200),
        vendorBillId: record.vendorBillId,
      })
      return
    }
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
