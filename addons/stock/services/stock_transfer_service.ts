import StockTransfer from '../models/stock_transfer.ts'
import stockService from './stock_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'
import { DEFAULT_STOCK_CONFIG } from '../constants.ts'

export interface CreateTransferInput {
  sourceLocationId: number
  destLocationId: number
  productId: number
  quantity: number
  scheduledDate?: string
  notes?: string | null
}

export interface ValidateTransferResult {
  transfer: StockTransfer
  deliveredQty: number
  remainingQty: number
  backorder: StockTransfer | null
}

/**
 * Application service encapsulating internal warehouse transfer lifecycle:
 * creation, validation with multi-step route chaining & automatic backorders, and cancellation.
 */
class StockTransferService {
  async createTransfer(input: CreateTransferInput): Promise<StockTransfer> {
    if (
      !input.sourceLocationId ||
      Number.isNaN(input.sourceLocationId) ||
      !input.destLocationId ||
      Number.isNaN(input.destLocationId) ||
      !input.productId ||
      Number.isNaN(input.productId) ||
      input.quantity <= 0
    ) {
      throw new Error('Lütfen çıkış deposu, hedef depo, ürün ve geçerli bir miktar seçiniz.')
    }

    if (input.sourceLocationId === input.destLocationId) {
      throw new Error('Çıkış ve hedef depo lokasyonu aynı olamaz.')
    }

    const ref = await generateSequence(StockTransfer, {
      prefix: DEFAULT_STOCK_CONFIG.transferPrefix,
      year: new Date().getFullYear(),
      padding: 4,
      column: 'reference',
    })

    const transfer = await StockTransfer.create({
      reference: ref,
      sourceLocationId: input.sourceLocationId,
      destLocationId: input.destLocationId,
      productId: input.productId,
      quantity: input.quantity,
      status: 'ready',
      scheduledDate: input.scheduledDate || new Date().toISOString().split('T')[0],
      notes: input.notes?.trim() || null,
    })

    await audit.log({
      module: 'stock',
      action: 'Depo Transfer Talebi Oluşturuldu',
      summary: `[${transfer.reference}] dahili transfer irsaliyesi açıldı (${input.quantity} adet).`,
      entityType: 'stock_transfer',
      entityId: transfer.id,
    })

    return transfer
  }

  async validateTransfer(
    transferId: number,
    requestedDeliveredQty?: number
  ): Promise<ValidateTransferResult> {
    const transfer = await StockTransfer.query()
      .where('id', transferId)
      .preload('product')
      .preload('sourceLocation')
      .preload('destLocation')
      .first()

    if (!transfer || transfer.status === 'done') {
      throw new Error('Transfer bulunamadı veya zaten tamamlanmış.')
    }

    const totalQty = Number(transfer.quantity)
    const deliveredQty =
      requestedDeliveredQty !== undefined &&
      !Number.isNaN(requestedDeliveredQty) &&
      requestedDeliveredQty > 0
        ? Math.min(totalQty, requestedDeliveredQty)
        : totalQty

    const remainingQty = totalQty - deliveredQty
    const today = new Date().toISOString().split('T')[0]

    await stockService.recordMove({
      reference: transfer.reference,
      productId: transfer.productId,
      productName: transfer.product ? transfer.product.name : 'Ürün',
      sourceLocationId: transfer.sourceLocationId,
      destinationLocationId: transfer.destLocationId,
      quantity: deliveredQty,
      lotId: transfer.lotId,
      status: 'done',
    })

    transfer.quantity = deliveredQty
    transfer.status = 'done'
    transfer.doneDate = today
    await transfer.save()

    // Multi-Step Routes: unlock chained downstream transfers
    if (transfer.nextTransferId) {
      const nextTrf = await StockTransfer.find(transfer.nextTransferId)
      if (nextTrf && nextTrf.status === 'waiting') {
        nextTrf.status = 'ready'
        await nextTrf.save()
      }
    }

    const childTransfers = await StockTransfer.query()
      .where('parentTransferId', transfer.id)
      .where('status', 'waiting')
    for (const child of childTransfers) {
      child.status = 'ready'
      await child.save()
    }

    // Automatic backorder for partial deliveries
    let backorder: StockTransfer | null = null
    if (remainingQty > 0) {
      backorder = await StockTransfer.create({
        reference: `${transfer.reference}-BO`,
        backorderId: transfer.id,
        sourceLocationId: transfer.sourceLocationId,
        destLocationId: transfer.destLocationId,
        productId: transfer.productId,
        quantity: remainingQty,
        lotId: transfer.lotId,
        status: 'ready',
        scheduledDate: transfer.scheduledDate,
        notes: `[Otomatik Backorder] [${transfer.reference}] transferinden kalan ${remainingQty} adet bakiye.`,
      })

      await audit.log({
        module: 'stock',
        action: 'Kısmi Sevkiyat Backorder Oluşturuldu',
        summary: `[${transfer.reference}] kısmi (${deliveredQty}/${totalQty}) tamamlandı, kalan ${remainingQty} adet için [${backorder.reference}] açıldı.`,
        entityType: 'stock_transfer',
        entityId: backorder.id,
      })
    }

    await audit.log({
      module: 'stock',
      action: 'Depo Transferi Tamamlandı',
      summary: `[${transfer.reference}] ${deliveredQty} adet "${transfer.product?.name}" [${transfer.sourceLocation?.name}] ➔ [${transfer.destLocation?.name}] deposuna taşındı.`,
      entityType: 'stock_transfer',
      entityId: transfer.id,
    })

    return { transfer, deliveredQty, remainingQty, backorder }
  }

  async cancelTransfer(transferId: number): Promise<StockTransfer | null> {
    const transfer = await StockTransfer.find(transferId)
    if (transfer && transfer.status !== 'done') {
      transfer.status = 'cancelled'
      await transfer.save()
      return transfer
    }
    return null
  }
}

export const stockTransferService = new StockTransferService()
export default stockTransferService
