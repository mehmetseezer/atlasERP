import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { DateTime } from 'luxon'
import StockMove from '../models/stock_move.ts'
import StockQuant from '../models/stock_quant.ts'
import StockReservation from '../models/stock_reservation.ts'

export interface ReservationResult {
  success: boolean
  reservedQuantity: number
  missingQuantity: number
}

export class StockReservationService {
  /**
   * 🔒 Atomically reserves stock for a given StockMove.
   * Locks candidate quants deterministically (ORDER BY id ASC FOR UPDATE) to prevent race conditions and deadlocks.
   * Invariant: StockQuant.reserved_quantity ≡ SUM(StockReservation.quantity WHERE status = 'active')
   */
  async reserveMove(
    moveId: number,
    externalTrx?: TransactionClientContract
  ): Promise<ReservationResult> {
    const execute = async (trx: TransactionClientContract): Promise<ReservationResult> => {
      const move = await StockMove.query({ client: trx })
        .where('id', moveId)
        .forUpdate()
        .firstOrFail()

      if (move.state === 'done' || move.state === 'cancelled') {
        throw new Error(`Cannot reserve stock for move ${move.id} in state '${move.state}'`)
      }

      const totalRequired = Number(move.productUomQty || move.quantity || 0)
      if (totalRequired <= 0) {
        return { success: true, reservedQuantity: 0, missingQuantity: 0 }
      }

      // Check existing active reservations for this move
      const existingActiveReservations = await StockReservation.query({ client: trx })
        .where('stock_move_id', move.id)
        .where('status', 'active')

      const currentlyReserved = existingActiveReservations.reduce(
        (acc, r) => acc + Number(r.quantity),
        0
      )

      let remainingNeeded = totalRequired - currentlyReserved
      if (remainingNeeded <= 0) {
        move.state = 'assigned'
        move.status = 'assigned'
        move.useTransaction(trx)
        await move.save()
        return { success: true, reservedQuantity: currentlyReserved, missingQuantity: 0 }
      }

      // Query candidate quants with deterministic ordering to prevent deadlock
      const candidateQuantsQuery = StockQuant.query({ client: trx })
        .where('company_id', move.companyId)
        .where('product_id', move.productId)
        .where('location_id', move.locationId || move.sourceLocationId)
        .orderBy('id', 'asc')
        .forUpdate()

      if (move.lotId) {
        candidateQuantsQuery.where('lot_id', move.lotId)
      }

      const candidateQuants = await candidateQuantsQuery

      let newlyReserved = 0
      for (const quant of candidateQuants) {
        const available = Math.max(0, Number(quant.quantity) - Number(quant.reservedQuantity))
        if (available <= 0) continue

        const toAllocate = Math.min(available, remainingNeeded)

        // Create explicit allocation record
        const reservation = new StockReservation()
        reservation.stockMoveId = move.id
        reservation.stockQuantId = quant.id
        reservation.quantity = toAllocate
        reservation.status = 'active'
        reservation.useTransaction(trx)
        await reservation.save()

        // Update quant reserved quantity
        quant.reservedQuantity = Number(quant.reservedQuantity) + toAllocate
        quant.version = (quant.version || 0) + 1
        quant.useTransaction(trx)
        await quant.save()

        newlyReserved += toAllocate
        remainingNeeded -= toAllocate

        if (remainingNeeded <= 0) break
      }

      const totalAllocated = currentlyReserved + newlyReserved
      const isFullyReserved = totalAllocated >= totalRequired

      if (isFullyReserved) {
        move.state = 'assigned'
        move.status = 'assigned'
      } else {
        move.state = 'confirmed'
        move.status = 'confirmed'
      }

      move.useTransaction(trx)
      await move.save()

      return {
        success: isFullyReserved,
        reservedQuantity: totalAllocated,
        missingQuantity: Math.max(0, totalRequired - totalAllocated),
      }
    }

    if (externalTrx) {
      return execute(externalTrx)
    } else {
      return db.transaction(execute)
    }
  }

  /**
   * 🔓 Releases active stock reservations for a given StockMove.
   */
  async releaseReservations(
    moveId: number,
    externalTrx?: TransactionClientContract
  ): Promise<number> {
    const execute = async (trx: TransactionClientContract): Promise<number> => {
      const activeReservations = await StockReservation.query({ client: trx })
        .where('stock_move_id', moveId)
        .where('status', 'active')

      let totalReleased = 0

      for (const reservation of activeReservations) {
        const quant = await StockQuant.query({ client: trx })
          .where('id', reservation.stockQuantId)
          .forUpdate()
          .first()

        if (quant) {
          quant.reservedQuantity = Math.max(
            0,
            Number(quant.reservedQuantity) - Number(reservation.quantity)
          )
          quant.version = (quant.version || 0) + 1
          quant.useTransaction(trx)
          await quant.save()
        }

        reservation.status = 'released'
        reservation.releasedAt = DateTime.now()
        reservation.useTransaction(trx)
        await reservation.save()

        totalReleased += Number(reservation.quantity)
      }

      const move = await StockMove.find(moveId, { client: trx })
      if (move && move.state === 'assigned') {
        move.state = 'confirmed'
        move.status = 'confirmed'
        move.useTransaction(trx)
        await move.save()
      }

      return totalReleased
    }

    if (externalTrx) {
      return execute(externalTrx)
    } else {
      return db.transaction(execute)
    }
  }

  /**
   * 🎯 Consumes active stock reservations upon physical move completion.
   * Atomically decreases quant.reserved_quantity since physical balance is now being decreased via ledger entry.
   */
  async consumeReservations(
    moveId: number,
    externalTrx?: TransactionClientContract
  ): Promise<number> {
    const execute = async (trx: TransactionClientContract): Promise<number> => {
      const activeReservations = await StockReservation.query({ client: trx })
        .where('stock_move_id', moveId)
        .where('status', 'active')

      let totalConsumed = 0

      for (const reservation of activeReservations) {
        const quant = await StockQuant.query({ client: trx })
          .where('id', reservation.stockQuantId)
          .forUpdate()
          .first()

        if (quant) {
          quant.reservedQuantity = Math.max(
            0,
            Number(quant.reservedQuantity) - Number(reservation.quantity)
          )
          quant.version = (quant.version || 0) + 1
          quant.useTransaction(trx)
          await quant.save()
        }

        reservation.status = 'consumed'
        reservation.consumedAt = DateTime.now()
        reservation.useTransaction(trx)
        await reservation.save()

        totalConsumed += Number(reservation.quantity)
      }

      return totalConsumed
    }

    if (externalTrx) {
      return execute(externalTrx)
    } else {
      return db.transaction(execute)
    }
  }
}

export default new StockReservationService()
