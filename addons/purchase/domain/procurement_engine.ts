/**
 * ProcurementEngine — SAP MM / Dynamics 365 Procurement & Sourcing Domain Engine.
 * - 3-Way Matching (PO Qty vs Received Qty vs Billed Qty)
 * - Weighted Multi-Vendor RFQ Bid Scoring
 * - Approval Threshold Evaluation
 */

export interface ThreeWayMatchLineInput {
  productName: string
  qtyOrdered: number
  qtyReceived: number
  qtyBilled: number
  unitPrice: number
}

export interface ThreeWayMatchSummary {
  status: 'matched' | 'pending' | 'variance'
  orderedTotal: number
  receivedTotal: number
  billedTotal: number
  qtyReceivedPercent: number
  qtyBilledPercent: number
  varianceAmount: number
  varianceReasons: string[]
}

export interface RfqBidInput {
  id: number
  supplierId: number
  supplierName: string
  totalPrice: number
  leadTimeDays: number
  qualityScore: number
  paymentTerms: string | null
  isWinner: boolean
}

export interface ScoredRfqBid extends RfqBidInput {
  weightedScore: number
  priceScore: number
  leadScore: number
  isRecommended: boolean
}

export class ProcurementEngine {
  /**
   * Evaluates SAP MM / Dynamics 365 3-Way Match across all PO lines.
   */
  static evaluateThreeWayMatch(
    lines: ThreeWayMatchLineInput[],
    tolerancePercent = 2
  ): ThreeWayMatchSummary {
    let orderedQty = 0
    let receivedQty = 0
    let billedQty = 0
    let orderedTotal = 0
    let receivedTotal = 0
    let billedTotal = 0
    const varianceReasons: string[] = []

    for (const l of lines) {
      const oq = Number(l.qtyOrdered || 0)
      const rq = Number(l.qtyReceived || 0)
      const bq = Number(l.qtyBilled || 0)
      const up = Number(l.unitPrice || 0)

      orderedQty += oq
      receivedQty += rq
      billedQty += bq
      orderedTotal += oq * up
      receivedTotal += rq * up
      billedTotal += bq * up

      if (bq > rq && rq > 0) {
        varianceReasons.push(`${l.productName}: Faturalanan (${bq}) > Teslim Alınan (${rq})`)
      }
      if (rq > oq * (1 + tolerancePercent / 100)) {
        varianceReasons.push(`${l.productName}: Teslim Alınan (${rq}) tolerans üstünde`)
      }
    }

    const qtyReceivedPercent =
      orderedQty > 0 ? Math.min(100, Math.round((receivedQty / orderedQty) * 100)) : 0
    const qtyBilledPercent =
      orderedQty > 0 ? Math.min(100, Math.round((billedQty / orderedQty) * 100)) : 0
    const varianceAmount = Math.abs(billedTotal - receivedTotal)

    let status: 'matched' | 'pending' | 'variance' = 'pending'
    if (varianceReasons.length > 0) {
      status = 'variance'
    } else if (orderedQty > 0 && receivedQty >= orderedQty && billedQty >= orderedQty) {
      status = 'matched'
    }

    return {
      status,
      orderedTotal,
      receivedTotal,
      billedTotal,
      qtyReceivedPercent,
      qtyBilledPercent,
      varianceAmount,
      varianceReasons,
    }
  }

  /**
   * Scores multi-vendor RFQ bids using configurable weights (Price 50%, Lead Time 25%, Quality 25%).
   */
  static scoreRfqBids(
    bids: RfqBidInput[],
    weights = { price: 0.5, lead: 0.25, quality: 0.25 }
  ): ScoredRfqBid[] {
    if (bids.length === 0) return []
    const validPrices = bids.map((b) => Number(b.totalPrice || 0)).filter((p) => p > 0)
    const minPrice = validPrices.length > 0 ? Math.min(...validPrices) : 1
    const validLeads = bids.map((b) => Math.max(1, Number(b.leadTimeDays || 1)))
    const minLead = Math.min(...validLeads)

    const scored = bids.map((b) => {
      const price = Number(b.totalPrice || 0)
      const lead = Math.max(1, Number(b.leadTimeDays || 1))
      const priceScore = price > 0 ? Math.min(100, Math.round((minPrice / price) * 100)) : 0
      const leadScore = Math.min(100, Math.round((minLead / lead) * 100))
      const qualityScore = Math.max(0, Math.min(100, Number(b.qualityScore || 80)))
      const weightedScore = Math.round(
        priceScore * weights.price + leadScore * weights.lead + qualityScore * weights.quality
      )
      return {
        ...b,
        priceScore,
        leadScore,
        weightedScore,
        isRecommended: false,
      }
    })

    scored.sort((a, b) => b.weightedScore - a.weightedScore)
    if (scored.length > 0) scored[0].isRecommended = true
    return scored
  }
}
