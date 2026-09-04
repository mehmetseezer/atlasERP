import db from '@adonisjs/lucid/services/db'
import type { TransactionClient } from '@adonisjs/lucid/types/database'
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
      const internalLocs = await StockLocation.query().where('type', 'internal').where('active', true)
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
      const internalLocs = await StockLocation.query().where('type', 'internal').where('active', true)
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
    externalTrx?: TransactionClient
  ): Promise<ReservationResult> {
    if (quantity <= 0) {
      return { success: true, reserved: 0, missing: 0 }
    }

    const executeReservation = async (trx: TransactionClient): Promise<ReservationResult> => {
      // Satır kilitleme ile quants çekilir
      let query = StockQuant.query({ client: trx })
        .where('product_id', productId)
        .where('location_id', locationId)
        .forUpdate()

      if (lotId !== undefined && lotId !== null) {
        query = query.where('lot_id', lotId)
      }

      const quants = await query

      let needed = quantity
      let totalReserved = 0

      for (const quant of quants) {
        const available = Math.max(0, Number(quant.quantity) - Number(quant.reservedQuantity))
        if (available <= 0) continue

        const toReserve = Math.min(needed, available)
        quant.reservedQuantity = Number(quant.reservedQuantity) + toReserve
        await quant.useTransaction(trx).save()

        totalReserved += toReserve
        needed -= toReserve

        if (needed <= 0) break
      }

      const success = needed <= 0
      return {
        success,
        reserved: totalReserved,
        missing: Math.max(0, needed),
      }
    }

    if (externalTrx) {
      return await executeReservation(externalTrx)
    } else {
      return await db.transaction(executeReservation)
    }
  }

  /**
   * 🔓 Rezervasyonu serbest bırakır (Unreserve)
   */
  async unreserve(
    productId: number,
    locationId: number,
    quantity: number,
    lotId?: number | null,
    externalTrx?: TransactionClient
  ): Promise<number> {
    if (quantity <= 0) return 0

    const executeUnreserve = async (trx: TransactionClient): Promise<number> => {
      let query = StockQuant.query({ client: trx })
        .where('product_id', productId)
        .where('location_id', locationId)
        .where('reserved_quantity', '>', 0)
        .forUpdate()

      if (lotId !== undefined && lotId !== null) {
        query = query.where('lot_id', lotId)
      }

      const quants = await query

      let toRelease = quantity
      let totalReleased = 0

      for (const quant of quants) {
        const currentReserved = Number(quant.reservedQuantity)
        const releasing = Math.min(toRelease, currentReserved)

        quant.reservedQuantity = Math.max(0, currentReserved - releasing)
        await quant.useTransaction(trx).save()

        totalReleased += releasing
        toRelease -= releasing

        if (toRelease <= 0) break
      }

      return totalReleased
    }

    if (externalTrx) {
      return await executeUnreserve(externalTrx)
    } else {
      return await db.transaction(executeUnreserve)
    }
  }

  /**
   * 🔄 Stok Hareketi Doğrulandığında (Stock Move Done) Quants'ı atomik olarak günceller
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
    externalTrx?: TransactionClient
  ): Promise<void> {
    const executeApply = async (trx: TransactionClient) => {
      const sourceLoc = await StockLocation.find(data.sourceLocationId, { client: trx })
      const destLoc = await StockLocation.find(data.destinationLocationId, { client: trx })

      const qty = Number(data.quantity)
      if (qty <= 0) return

      // 1. Çıkış Lokasyonu Internal ise: Kaynak Quant'tan düş
      if (sourceLoc && sourceLoc.type === 'internal') {
        let sourceQuant = await StockQuant.query({ client: trx })
          .where('product_id', data.productId)
          .where('location_id', data.sourceLocationId)
          .where((builder) => {
            if (data.lotId) {
              builder.where('lot_id', data.lotId)
            } else {
              builder.whereNull('lot_id')
            }
          })
          .forUpdate()
          .first()

        if (!sourceQuant) {
          sourceQuant = new StockQuant()
          sourceQuant.productId = data.productId
          sourceQuant.locationId = data.sourceLocationId
          sourceQuant.lotId = data.lotId || null
          sourceQuant.quantity = 0
          sourceQuant.reservedQuantity = 0
        }

        sourceQuant.quantity = Number(sourceQuant.quantity) - qty
        if (data.isReserved) {
          sourceQuant.reservedQuantity = Math.max(0, Number(sourceQuant.reservedQuantity) - qty)
        }
        await sourceQuant.useTransaction(trx).save()
      }

      // 2. Giriş Lokasyonu Internal ise: Hedef Quant'a ekle
      if (destLoc && destLoc.type === 'internal') {
        let destQuant = await StockQuant.query({ client: trx })
          .where('product_id', data.productId)
          .where('location_id', data.destinationLocationId)
          .where((builder) => {
            if (data.lotId) {
              builder.where('lot_id', data.lotId)
            } else {
              builder.whereNull('lot_id')
            }
          })
          .forUpdate()
          .first()

        if (!destQuant) {
          destQuant = new StockQuant()
          destQuant.productId = data.productId
          destQuant.locationId = data.destinationLocationId
          destQuant.lotId = data.lotId || null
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
