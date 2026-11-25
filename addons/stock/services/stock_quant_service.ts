import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import StockQuant from '../models/stock_quant.ts'
import StockLocation from '../models/stock_location.ts'
import { DateTime } from 'luxon'

export interface ReservationResult {
  success: boolean
  reserved: number
  missing: number
}

/**
 * 📦 StockQuantService — Odoo Standartlarında Atomik Stok & Rezervasyon Motoru
 * Row-Level Locking ve Transaction bütünlüğü ile yarış durumlarını (Race Conditions) engeller.
 */
export class StockQuantService {
  /**
   * ⚡ Belirli lokasyon ve üründeki kullanılabilir (rezerve edilmemiş) net stok miktarını döner
   */
  async getAvailableQuantity(
    productId: number,
    locationId?: number,
    lotId?: number | null
  ): Promise<number> {
    const query = StockQuant.query().where('product_id', productId)

    if (locationId) {
      query.where('location_id', locationId)
    } else {
      // Sadece dahili (internal) lokasyonlar
      const internalLocs = await StockLocation.query()
        .where('type', 'internal')
        .where('active', true)
      const locIds = internalLocs.map((l) => l.id)
      if (locIds.length > 0) {
        query.whereIn('location_id', locIds)
      }
    }

    if (lotId !== undefined && lotId !== null) {
      query.where('lot_id', lotId)
    }

    const quants = await query
    return quants.reduce((acc, q) => acc + q.availableQuantity, 0)
  }

  /**
   * ⚡ Toplam fiziki eldeki (On Hand) stok miktarını döner
   */
  async getOnHandQuantity(
    productId: number,
    locationId?: number,
    lotId?: number | null
  ): Promise<number> {
    const query = StockQuant.query().where('product_id', productId)

    if (locationId) {
      query.where('location_id', locationId)
    } else {
      const internalLocs = await StockLocation.query()
        .where('type', 'internal')
        .where('active', true)
      const locIds = internalLocs.map((l) => l.id)
      if (locIds.length > 0) {
        query.whereIn('location_id', locIds)
      }
    }

    if (lotId !== undefined && lotId !== null) {
      query.where('lot_id', lotId)
    }

    const quants = await query
    return quants.reduce((acc, q) => acc + Number(q.quantity), 0)
  }

  /**
   * 🔒 Atomik Rezervasyon: Belirtilen miktarı satır kilitleme (FOR UPDATE) ile rezerve eder
   */
  async reserve(
    productId: number,
    locationId: number,
    quantity: number,
    lotId?: number | null,
    externalTrx?: TransactionClientContract
  ): Promise<ReservationResult> {
    return this.reserveQuantity(productId, locationId, quantity, lotId, externalTrx)
  }

  async reserveQuantity(
    productId: number,
    locationId: number,
    quantity: number,
    lotId?: number | null,
    externalTrx?: TransactionClientContract
  ): Promise<ReservationResult> {
    const executeReservation = async (
      trx: TransactionClientContract
    ): Promise<ReservationResult> => {
      // 1. SELECT FOR UPDATE (Pessimistic Locking ile yarış durumlarını önle)
      let quant = await StockQuant.query({ client: trx })
        .where('productId', productId)
        .where('locationId', locationId)
        .if(lotId, (q) => q.where('lotId', lotId!))
        .if(!lotId, (q) => q.whereNull('lotId'))
        .forUpdate()
        .first()

      const currentAvailable = quant ? quant.availableQuantity : 0

      if (currentAvailable <= 0) {
        return { success: false, reserved: 0, missing: quantity }
      }

      const toReserve = Math.min(quantity, currentAvailable)
      const missing = quantity - toReserve

      if (!quant) {
        quant = new StockQuant()
        quant.productId = productId
        quant.locationId = locationId
        quant.lotId = lotId || null
        quant.quantity = 0
        quant.reservedQuantity = toReserve
        quant.useTransaction(trx)
        await quant.save()
      } else {
        quant.useTransaction(trx)
        quant.reservedQuantity = Number(quant.reservedQuantity) + toReserve
        await quant.save()
      }

      return {
        success: missing === 0,
        reserved: toReserve,
        missing,
      }
    }

    if (externalTrx) {
      return executeReservation(externalTrx)
    } else {
      return db.transaction(executeReservation)
    }
  }

  /**
   * 🔓 Rezerve edilmiş stok miktarını serbest bırakır (Unreserve)
   */
  async unreserve(
    productId: number,
    locationId: number,
    quantity: number,
    lotId?: number | null,
    externalTrx?: TransactionClientContract
  ): Promise<number> {
    return this.unreserveQuantity(productId, locationId, quantity, lotId, externalTrx)
  }

  async unreserveQuantity(
    productId: number,
    locationId: number,
    quantity: number,
    lotId?: number | null,
    externalTrx?: TransactionClientContract
  ): Promise<number> {
    const executeUnreserve = async (trx: TransactionClientContract): Promise<number> => {
      const quant = await StockQuant.query({ client: trx })
        .where('productId', productId)
        .where('locationId', locationId)
        .if(lotId, (q) => q.where('lotId', lotId!))
        .if(!lotId, (q) => q.whereNull('lotId'))
        .forUpdate()
        .first()

      if (!quant) return 0

      const toUnreserve = Math.min(quantity, Number(quant.reservedQuantity))
      quant.useTransaction(trx)
      quant.reservedQuantity = Math.max(0, Number(quant.reservedQuantity) - toUnreserve)
      await quant.save()

      return toUnreserve
    }

    if (externalTrx) {
      return executeUnreserve(externalTrx)
    } else {
      return db.transaction(executeUnreserve)
    }
  }

  /**
   * 🔄 Stok Hareketi Tamamlandığında Quant Değerlerini Kesinleştirir (Apply Move)
   */
  async applyMove(
    data: {
      productId: number
      sourceLocationId: number
      destinationLocationId: number
      quantity: number
      lotId?: number | null
      isReserved?: boolean
    },
    externalTrx?: TransactionClientContract
  ): Promise<void> {
    return this.applyStockMoveQuant(
      data.productId,
      data.sourceLocationId,
      data.destinationLocationId,
      data.quantity,
      data.lotId,
      data.isReserved,
      externalTrx
    )
  }

  /**
   * 🔄 Stok Hareketi Tamamlandığında Quant Değerlerini Kesinleştirir (Apply Move)
   * Çıkış lokasyonunda on_hand ve reserved azaltılır, varış lokasyonunda on_hand artırılır.
   */
  async applyStockMoveQuant(
    productId: number,
    sourceLocationId: number,
    destLocationId: number,
    quantity: number,
    lotId?: number | null,
    isReserved?: boolean,
    externalTrx?: TransactionClientContract
  ): Promise<void> {
    const executeApply = async (trx: TransactionClientContract) => {
      const sourceLoc = await StockLocation.find(sourceLocationId, { client: trx })
      const destLoc = await StockLocation.find(destLocationId, { client: trx })

      const qty = Number(quantity)
      if (qty <= 0) return

      // 1. Çıkış Lokasyonu Internal ise: Kaynak Quant'tan düş
      if (sourceLoc && sourceLoc.type === 'internal') {
        let sourceQuant = await StockQuant.query({ client: trx })
          .where('product_id', productId)
          .where('location_id', sourceLocationId)
          .where((builder) => {
            if (lotId) {
              builder.where('lot_id', lotId)
            } else {
              builder.whereNull('lot_id')
            }
          })
          .forUpdate()
          .first()

        if (!sourceQuant) {
          sourceQuant = new StockQuant()
          sourceQuant.productId = productId
          sourceQuant.locationId = sourceLocationId
          sourceQuant.lotId = lotId || null
          sourceQuant.quantity = 0
          sourceQuant.reservedQuantity = 0
        }

        sourceQuant.quantity = Number(sourceQuant.quantity) - qty
        if (isReserved) {
          sourceQuant.reservedQuantity = Math.max(0, Number(sourceQuant.reservedQuantity) - qty)
        }
        await sourceQuant.useTransaction(trx).save()
      }

      // 2. Giriş Lokasyonu Internal ise: Hedef Quant'a ekle
      if (destLoc && destLoc.type === 'internal') {
        let destQuant = await StockQuant.query({ client: trx })
          .where('product_id', productId)
          .where('location_id', destLocationId)
          .where((builder) => {
            if (lotId) {
              builder.where('lot_id', lotId)
            } else {
              builder.whereNull('lot_id')
            }
          })
          .forUpdate()
          .first()

        if (!destQuant) {
          destQuant = new StockQuant()
          destQuant.productId = productId
          destQuant.locationId = destLocationId
          destQuant.lotId = lotId || null
          destQuant.quantity = 0
          destQuant.reservedQuantity = 0
          destQuant.inDate = DateTime.now()
        }

        destQuant.quantity = Number(destQuant.quantity) + qty
        await destQuant.useTransaction(trx).save()
      }
    }

    if (externalTrx) {
      await executeApply(externalTrx)
    } else {
      await db.transaction(executeApply)
    }
  }
}

export default new StockQuantService()
