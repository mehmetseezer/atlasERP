import Partner from '../../base/models/partner.ts'
import SalesOrder from '../models/sales_order.ts'
import { CreditLimitExceededError } from '../domain/errors.ts'

export interface CreditCheckResult {
  allowed: boolean
  useCreditLimit: boolean
  creditLimit: number
  currentExposure: number
  orderAmount: number
  totalProjectedExposure: number
}

export class CreditLimitService {
  /**
   * Check customer credit limit against confirmed + active orders
   */
  async check(
    partnerId: number,
    companyId: number,
    orderAmount: number,
    throwOnExceeded: boolean = false,
    client?: any
  ): Promise<CreditCheckResult> {
    const partner = client
      ? await Partner.query({ client }).where('id', partnerId).firstOrFail()
      : await Partner.findOrFail(partnerId)

    if (!partner.useCreditLimit || Number(partner.creditLimit) <= 0) {
      return {
        allowed: true,
        useCreditLimit: false,
        creditLimit: 0,
        currentExposure: 0,
        orderAmount,
        totalProjectedExposure: orderAmount,
      }
    }

    const limit = Number(partner.creditLimit)

    // Calculate current exposure from confirmed and uncompleted sales orders in this company
    const query = client ? SalesOrder.query({ client }) : SalesOrder.query()
    const activeOrders = await query
      .where('partner_id', partnerId)
      .where('company_id', companyId)
      .whereIn('state', ['confirmed'])

    const currentExposure = activeOrders.reduce(
      (sum, ord) => sum + (Number(ord.amountTotal ?? ord.totalAmount) || 0),
      0
    )

    const totalProjectedExposure = currentExposure + orderAmount
    const allowed = totalProjectedExposure <= limit

    if (!allowed && throwOnExceeded) {
      throw new CreditLimitExceededError(
        `Müşteri kredi limiti aşıldı! Limit: ${limit.toLocaleString('tr-TR')} TL, Mevcut Risk: ${currentExposure.toLocaleString('tr-TR')} TL, Sipariş: ${orderAmount.toLocaleString('tr-TR')} TL`
      )
    }

    return {
      allowed,
      useCreditLimit: true,
      creditLimit: limit,
      currentExposure,
      orderAmount,
      totalProjectedExposure,
    }
  }
}

export const creditLimitService = new CreditLimitService()
