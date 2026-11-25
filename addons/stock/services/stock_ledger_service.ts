import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { DateTime } from 'luxon'
import StockLedgerEntry from '../models/stock_ledger_entry.ts'
import StockQuant from '../models/stock_quant.ts'
import StockReservation from '../models/stock_reservation.ts'

export interface AppendLedgerEntryDTO {
  companyId: number
  productId: number
  locationId: number
  lotId?: number | null
  quantityDelta: number
  moveLineId?: number | null
  reference?: string | null
}

export class StockLedgerService {
  /**
   * 📜 Append an immutable ledger entry and atomically project into StockQuant.
   * Both ledger insertion and quant projection occur in the EXACT SAME transaction.
   */
  async appendEntry(
    dto: AppendLedgerEntryDTO,
    externalTrx?: TransactionClientContract
  ): Promise<StockLedgerEntry> {
    const execute = async (trx: TransactionClientContract): Promise<StockLedgerEntry> => {
      const lotId = dto.lotId ?? null

      // 1. Create immutable ledger entry
      const entry = new StockLedgerEntry()
      entry.companyId = dto.companyId
      entry.productId = dto.productId
      entry.locationId = dto.locationId
      entry.lotId = lotId
      entry.quantityDelta = Number(dto.quantityDelta)
      entry.moveLineId = dto.moveLineId ?? null
      entry.reference = dto.reference ?? null
      entry.useTransaction(trx)
      await entry.save()

      // 2. Atomic Quant Projection (Row-Locking)
      let quant = await StockQuant.query({ client: trx })
        .where('company_id', dto.companyId)
        .where('product_id', dto.productId)
        .where('location_id', dto.locationId)
        .where((builder) => {
          if (lotId !== null) {
            builder.where('lot_id', lotId)
          } else {
            builder.whereNull('lot_id')
          }
        })
        .forUpdate()
        .first()

      if (!quant) {
        quant = new StockQuant()
        quant.companyId = dto.companyId
        quant.productId = dto.productId
        quant.locationId = dto.locationId
        quant.lotId = lotId
        quant.quantity = 0
        quant.reservedQuantity = 0
        quant.version = 1
        if (dto.quantityDelta > 0) {
          quant.inDate = DateTime.now()
        }
      }

      quant.quantity = Number(quant.quantity) + Number(dto.quantityDelta)
      quant.version = (quant.version || 0) + 1
      quant.useTransaction(trx)
      await quant.save()

      return entry
    }

    if (externalTrx) {
      return execute(externalTrx)
    } else {
      return db.transaction(execute)
    }
  }

  /**
   * 🔄 Reconciliation / Recovery: Deterministically recompute StockQuants from StockLedgerEntries and StockReservations.
   * Ground-truth invariant: StockQuant.quantity ≡ SUM(StockLedgerEntry.quantity_delta)
   * Reserved-quantity invariant: StockQuant.reserved_quantity ≡ SUM(StockReservation.quantity WHERE status = 'active')
   */
  async recomputeQuants(
    companyId: number,
    productId?: number,
    externalTrx?: TransactionClientContract
  ): Promise<{ quantsRecomputed: number; correctionsMade: number }> {
    const execute = async (trx: TransactionClientContract) => {
      // 1. Group ledger entries by (company_id, product_id, location_id, lot_id)
      const ledgerQuery = trx
        .from('stock_ledger_entries')
        .select('company_id', 'product_id', 'location_id', 'lot_id')
        .sum('quantity_delta as total_quantity')
        .where('company_id', companyId)
        .groupBy('company_id', 'product_id', 'location_id', 'lot_id')

      if (productId) {
        ledgerQuery.where('product_id', productId)
      }

      const ledgerTotals = await ledgerQuery

      // 2. Fetch existing quants
      const quantQuery = StockQuant.query({ client: trx }).where('company_id', companyId)
      if (productId) {
        quantQuery.where('product_id', productId)
      }
      const existingQuants = await quantQuery

      let correctionsMade = 0
      let quantsRecomputed = 0

      // Map existing quants by composite key
      const keyOf = (c: number, p: number, l: number, lot: number | null) =>
        `${c}_${p}_${l}_${lot ?? 'null'}`

      const quantMap = new Map<string, StockQuant>()
      for (const q of existingQuants) {
        quantMap.set(keyOf(q.companyId, q.productId, q.locationId, q.lotId), q)
      }

      // 3. Process ledger sums
      for (const row of ledgerTotals) {
        const cId = Number(row.company_id)
        const pId = Number(row.product_id)
        const locId = Number(row.location_id)
        const lId = row.lot_id !== null ? Number(row.lot_id) : null
        const expectedQty = Number(row.total_quantity) || 0

        const key = keyOf(cId, pId, locId, lId)
        let quant = quantMap.get(key)

        if (!quant) {
          quant = new StockQuant()
          quant.companyId = cId
          quant.productId = pId
          quant.locationId = locId
          quant.lotId = lId
          quant.quantity = expectedQty
          quant.reservedQuantity = 0
          quant.version = 1
          quant.useTransaction(trx)
          await quant.save()
          correctionsMade++
        } else {
          // Recompute active reservations for this quant
          const activeRes = await StockReservation.query({ client: trx })
            .where('stock_quant_id', quant.id)
            .where('status', 'active')
            .sum('quantity as total_reserved')
            .first()

          const expectedReserved = Number(activeRes?.$extras?.total_reserved) || 0

          if (
            Number(quant.quantity) !== expectedQty ||
            Number(quant.reservedQuantity) !== expectedReserved
          ) {
            quant.quantity = expectedQty
            quant.reservedQuantity = expectedReserved
            quant.version = (quant.version || 0) + 1
            quant.useTransaction(trx)
            await quant.save()
            correctionsMade++
          }
        }
        quantsRecomputed++
      }

      return { quantsRecomputed, correctionsMade }
    }

    if (externalTrx) {
      return execute(externalTrx)
    } else {
      return db.transaction(execute)
    }
  }
}

export default new StockLedgerService()
