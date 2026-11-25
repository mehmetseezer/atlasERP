import StockPickingBatch, { type BatchPickingState } from '../models/stock_picking_batch.ts'
import StockTransfer from '../models/stock_transfer.ts'
import stockService from './stock_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'

export interface BatchValidationResult {
  batchId: number
  batchName: string
  totalTransfers: number
  successfulCount: number
  failedCount: number
  results: Array<{
    transferId: number
    reference: string
    success: boolean
    error?: string
  }>
  isBatchCompleted: boolean
}

/**
 * 📦 BatchPickingService — Odoo Standartlarında Toplu Depo Toplama Motoru (stock.picking.batch)
 * Hata İzolasyonu (Failure Isolation) ve Kümülatif Durum Yönetimi uygular.
 */
export class BatchPickingService {
  /**
   * 🔢 Sıralı Batch Kodu Üretir (Örn: BATCH-2026-0001)
   */
  async generateBatchReference(year = new Date().getFullYear()): Promise<string> {
    return generateSequence(StockPickingBatch, {
      prefix: 'BATCH',
      year,
      padding: 4,
      column: 'name',
    })
  }

  /**
   * ➕ Yeni Toplu Toplama Emri (Batch Picking) Oluşturur
   */
  async createBatch(data: {
    name?: string
    warehouseId?: number | null
    userId?: number | null
    pickingType: 'delivery' | 'receipt' | 'internal'
    scheduledDate?: string | null
    notes?: string | null
    transferIds?: number[]
  }): Promise<StockPickingBatch> {
    const name = data.name || (await this.generateBatchReference())

    const batch = await StockPickingBatch.create({
      name,
      warehouseId: data.warehouseId || null,
      userId: data.userId || null,
      pickingType: data.pickingType,
      state: 'draft',
      scheduledDate: data.scheduledDate ? (data.scheduledDate as any) : null,
      notes: data.notes || null,
    })

    if (data.transferIds && data.transferIds.length > 0) {
      await this.addTransfersToBatch(batch.id, data.transferIds)
    }

    await audit.log({
      module: 'stock',
      action: 'Toplu Toplama Emri (Batch) Oluşturuldu',
      summary: `"${batch.name}" toplu toplama grubu (${data.pickingType}) oluşturuldu.`,
      entityType: 'stock_picking_batch',
      entityId: batch.id,
    })

    return batch
  }

  /**
   * 📎 Transferleri Batch Grubuna Ekler
   */
  async addTransfersToBatch(batchId: number, transferIds: number[]): Promise<void> {
    const batch = await StockPickingBatch.findOrFail(batchId)
    if (batch.state === 'done' || batch.state === 'cancelled') {
      throw new Error(
        `Tamamlanmış veya iptal edilmiş batch (${batch.name}) grubuna transfer eklenemez!`
      )
    }

    await StockTransfer.query().whereIn('id', transferIds).update({ batchId: batch.id })
  }

  /**
   * ✂️ Transferi Batch Grubundan Çıkarır
   */
  async removeTransferFromBatch(transferId: number): Promise<void> {
    await StockTransfer.query().where('id', transferId).update({ batchId: null })
  }

  /**
   * 🚀 Batch Durumunu İlerletir (Örn: draft ➔ in_progress)
   */
  async updateBatchState(batchId: number, newState: BatchPickingState): Promise<StockPickingBatch> {
    const batch = await StockPickingBatch.findOrFail(batchId)
    batch.state = newState
    await batch.save()
    return batch
  }

  /**
   * ⚡ Toplu Doğrulama (Batch Validation)
   * Her transfer kendi yaşam döngüsü ve işlem sınırıyla (Failure Isolation) sevk edilir.
   */
  async validateBatch(batchId: number): Promise<BatchValidationResult> {
    const batch = await StockPickingBatch.query()
      .where('id', batchId)
      .preload('transfers')
      .firstOrFail()

    if (batch.state === 'done' || batch.state === 'cancelled') {
      throw new Error(`Bu batch (${batch.name}) zaten "${batch.state}" durumunda!`)
    }

    const transfers = batch.transfers
    const results: BatchValidationResult['results'] = []
    let successfulCount = 0
    let failedCount = 0

    // Batch'i in_progress yap
    batch.state = 'in_progress'
    await batch.save()

    for (const tr of transfers) {
      if (tr.status === 'done') {
        results.push({ transferId: tr.id, reference: tr.reference, success: true })
        successfulCount++
        continue
      }

      try {
        await stockService.validateTransfer(tr.id)
        results.push({ transferId: tr.id, reference: tr.reference, success: true })
        successfulCount++
      } catch (err) {
        failedCount++
        results.push({
          transferId: tr.id,
          reference: tr.reference,
          success: false,
          error: (err as Error)?.message || 'Transfer doğrulanamadı',
        })
      }
    }

    // Eğer tüm transferler başarıyla sevk edildiyse batch 'done' olur
    const isCompleted = failedCount === 0 && transfers.length > 0
    if (isCompleted) {
      batch.state = 'done'
      await batch.save()
    }

    await audit.log({
      module: 'stock',
      action: 'Batch Transferleri Doğrulandı',
      summary: `Batch "${batch.name}": ${successfulCount} başarılı, ${failedCount} başarısız transfer.`,
      entityType: 'stock_picking_batch',
      entityId: batch.id,
    })

    return {
      batchId: batch.id,
      batchName: batch.name,
      totalTransfers: transfers.length,
      successfulCount,
      failedCount,
      results,
      isBatchCompleted: isCompleted,
    }
  }
}

export const batchPickingService = new BatchPickingService()
export default batchPickingService
