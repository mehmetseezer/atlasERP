import PurchaseSetting from '../models/purchase_setting.ts'
import PurchaseOrder from '../models/purchase_order.ts'
import PurchaseOrderLine from '../models/purchase_order_line.ts'
import PurchaseRequisition from '../models/purchase_requisition.ts'
import PurchaseRequisitionLine from '../models/purchase_requisition_line.ts'
import PurchaseRfq from '../models/purchase_rfq.ts'
import PurchaseRfqBid from '../models/purchase_rfq_bid.ts'
import PurchaseAgreement from '../models/purchase_agreement.ts'
import purchaseService from './purchase_service.ts'
import { DEFAULT_PURCHASE_CONFIG } from '../constants.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'
import { roundMoney } from '../../../app/utils/money.ts'

export interface PurchaseModuleSettings {
  orderPrefix: string
  prPrefix: string
  rfqPrefix: string
  agreementPrefix: string
  defaultPaymentTerm: string
  autoReceipt: boolean
  approvalLimit: number
  threeWayMatching: boolean
  matchingTolerancePercent: number
  defaultIncoterms: string
}

const DEFAULTS: PurchaseModuleSettings = {
  orderPrefix: DEFAULT_PURCHASE_CONFIG.orderPrefix,
  prPrefix: 'PR',
  rfqPrefix: 'RFQ',
  agreementPrefix: 'AGR',
  defaultPaymentTerm: DEFAULT_PURCHASE_CONFIG.defaultPaymentTerm,
  autoReceipt: DEFAULT_PURCHASE_CONFIG.autoReceipt,
  approvalLimit: DEFAULT_PURCHASE_CONFIG.approvalLimit,
  threeWayMatching: DEFAULT_PURCHASE_CONFIG.threeWayMatching,
  matchingTolerancePercent: 2,
  defaultIncoterms: 'DAP',
}

class PurchaseEnterpriseService {
  async getSettings(): Promise<PurchaseModuleSettings> {
    const rows = await PurchaseSetting.query()
    const map = new Map<string, string | null>(rows.map((r) => [r.key, r.value]))
    const str = (k: string, fb: string) => {
      const v = map.get(k)
      return v && v.trim() ? v.trim() : fb
    }
    const bool = (k: string, fb: boolean) => {
      const v = map.get(k)
      return v === undefined || v === null ? fb : v === 'true' || v === '1'
    }
    const num = (k: string, fb: number) => {
      const v = map.get(k)
      const n = Number(v)
      return v !== undefined && v !== null && !Number.isNaN(n) ? n : fb
    }

    return {
      orderPrefix: str('orderPrefix', DEFAULTS.orderPrefix),
      prPrefix: str('prPrefix', DEFAULTS.prPrefix),
      rfqPrefix: str('rfqPrefix', DEFAULTS.rfqPrefix),
      agreementPrefix: str('agreementPrefix', DEFAULTS.agreementPrefix),
      defaultPaymentTerm: str('defaultPaymentTerm', DEFAULTS.defaultPaymentTerm),
      autoReceipt: bool('autoReceipt', DEFAULTS.autoReceipt),
      approvalLimit: num('approvalLimit', DEFAULTS.approvalLimit),
      threeWayMatching: bool('threeWayMatching', DEFAULTS.threeWayMatching),
      matchingTolerancePercent: num('matchingTolerancePercent', DEFAULTS.matchingTolerancePercent),
      defaultIncoterms: str('defaultIncoterms', DEFAULTS.defaultIncoterms),
    }
  }

  async saveSettings(payload: Record<string, unknown>): Promise<void> {
    for (const [key, raw] of Object.entries(payload)) {
      if (raw === undefined) continue
      const val = typeof raw === 'boolean' ? (raw ? 'true' : 'false') : String(raw ?? '').trim()
      const existing = await PurchaseSetting.query().where('key', key).first()
      if (existing) {
        existing.value = val
        await existing.save()
      } else {
        await PurchaseSetting.create({ key, value: val })
      }
    }
  }

  async createRequisition(data: {
    title: string
    department?: string | null
    requesterName?: string | null
    neededByDate?: string | null
    priority?: 'low' | 'normal' | 'high' | 'urgent'
    notes?: string | null
    productId?: number | null
    productName?: string
    qty?: number
    estimatedUnitPrice?: number
    lines?: Array<{
      productId?: number | null
      productName: string
      qty: number
      estimatedUnitPrice: number
    }>
  }): Promise<PurchaseRequisition> {
    const settings = await this.getSettings()
    const ref = await generateSequence(PurchaseRequisition, {
      prefix: settings.prPrefix || 'PR',
      year: new Date().getFullYear(),
      padding: 4,
    })

    const multiLines = (data.lines || []).filter((l) => l.productName && Number(l.qty) > 0)
    let estimatedTotal = 0
    if (multiLines.length > 0) {
      estimatedTotal = roundMoney(
        multiLines.reduce((s, l) => s + Number(l.qty) * Number(l.estimatedUnitPrice || 0), 0)
      )
    } else {
      const qty = Math.max(1, Number(data.qty || 1))
      const unitPrice = Math.max(0, Number(data.estimatedUnitPrice || 0))
      estimatedTotal = roundMoney(qty * unitPrice)
    }

    const pr = await PurchaseRequisition.create({
      ref,
      title: data.title.trim(),
      department: data.department?.trim() || null,
      requesterName: data.requesterName?.trim() || null,
      neededByDate: data.neededByDate || null,
      priority: data.priority || 'normal',
      status: 'submitted',
      estimatedTotal,
      notes: data.notes?.trim() || null,
    })

    if (multiLines.length > 0) {
      for (const l of multiLines) {
        const q = Math.max(1, Number(l.qty))
        const up = Math.max(0, Number(l.estimatedUnitPrice || 0))
        await PurchaseRequisitionLine.create({
          requisitionId: pr.id,
          productId: l.productId || null,
          productName: l.productName.trim(),
          qty: q,
          estimatedUnitPrice: up,
          subtotal: roundMoney(q * up),
        })
      }
    } else if (data.productName && data.productName.trim()) {
      const qty = Math.max(1, Number(data.qty || 1))
      const unitPrice = Math.max(0, Number(data.estimatedUnitPrice || 0))
      await PurchaseRequisitionLine.create({
        requisitionId: pr.id,
        productId: data.productId || null,
        productName: data.productName.trim(),
        qty,
        estimatedUnitPrice: unitPrice,
        subtotal: roundMoney(qty * unitPrice),
      })
    }

    return pr
  }

  async convertRequisitionToPo(requisitionId: number, supplierId: number): Promise<PurchaseOrder> {
    const pr = await PurchaseRequisition.query()
      .where('id', requisitionId)
      .preload('lines')
      .firstOrFail()

    const ref = await purchaseService.generateOrderReference()
    const totalAmount = roundMoney(
      pr.lines.reduce((s, l) => s + Number(l.subtotal || 0), 0) || Number(pr.estimatedTotal || 0)
    )

    const po = await PurchaseOrder.create({
      ref,
      supplierId,
      orderDate: new Date().toISOString().slice(0, 10),
      expectedDate: pr.neededByDate || null,
      status: 'draft',
      totalAmount,
      requisitionId: pr.id,
      notes: `Satın Alma Talebinden (${pr.ref}) dönüştürüldü: ${pr.title}`,
    })

    for (const line of pr.lines) {
      if (line.productId) {
        await PurchaseOrderLine.create({
          purchaseOrderId: po.id,
          productId: line.productId,
          productName: line.productName,
          qty: Number(line.qty || 1),
          unitPrice: Number(line.estimatedUnitPrice || 0),
          subtotal: Number(line.subtotal || 0),
        })
      }
    }

    pr.status = 'converted'
    pr.convertedPoId = po.id
    await pr.save()

    return po
  }

  async createRfq(data: {
    title: string
    deadlineDate?: string | null
    requisitionId?: number | null
    notes?: string | null
  }): Promise<PurchaseRfq> {
    const settings = await this.getSettings()
    const ref = await generateSequence(PurchaseRfq, {
      prefix: settings.rfqPrefix || 'RFQ',
      year: new Date().getFullYear(),
      padding: 4,
    })
    return PurchaseRfq.create({
      ref,
      title: data.title.trim(),
      requisitionId: data.requisitionId || null,
      deadlineDate: data.deadlineDate || null,
      status: 'open',
      notes: data.notes?.trim() || null,
    })
  }

  async addRfqBid(
    rfqId: number,
    data: {
      supplierId: number
      totalPrice: number
      leadTimeDays: number
      paymentTerms?: string | null
      qualityScore?: number
      notes?: string | null
    }
  ): Promise<PurchaseRfqBid> {
    const rfq = await PurchaseRfq.findOrFail(rfqId)
    const bid = await PurchaseRfqBid.create({
      rfqId: rfq.id,
      supplierId: data.supplierId,
      totalPrice: roundMoney(Number(data.totalPrice || 0)),
      currencyCode: 'TRY',
      leadTimeDays: Math.max(1, Number(data.leadTimeDays || 7)),
      paymentTerms: data.paymentTerms?.trim() || 'Net 30 Gün',
      qualityScore: Math.max(0, Math.min(100, Number(data.qualityScore || 80))),
      isWinner: false,
      notes: data.notes?.trim() || null,
    })
    if (rfq.status === 'open') {
      rfq.status = 'comparing'
      await rfq.save()
    }
    return bid
  }

  async awardRfqBid(rfqId: number, bidId: number): Promise<PurchaseOrder> {
    const rfq = await PurchaseRfq.findOrFail(rfqId)
    const bid = await PurchaseRfqBid.query()
      .where('id', bidId)
      .where('rfq_id', rfq.id)
      .firstOrFail()

    await PurchaseRfqBid.query().where('rfq_id', rfq.id).update({ is_winner: false })
    bid.isWinner = true
    await bid.save()

    const ref = await purchaseService.generateOrderReference()
    const po = await PurchaseOrder.create({
      ref,
      supplierId: bid.supplierId,
      orderDate: new Date().toISOString().slice(0, 10),
      status: 'draft',
      totalAmount: Number(bid.totalPrice || 0),
      paymentTerm: bid.paymentTerms || '30_days',
      notes: `RFQ (${rfq.ref}) kazanan tekliften oluşturuldu: ${rfq.title}`,
    })

    rfq.status = 'awarded'
    rfq.awardedVendorId = bid.supplierId
    rfq.awardedPoId = po.id
    await rfq.save()

    return po
  }

  async createAgreement(data: {
    title: string
    supplierId: number
    agreementType?: 'blanket' | 'call_off' | 'contract'
    startDate: string
    endDate: string
    targetAmount: number
    paymentTerms?: string | null
    notes?: string | null
  }): Promise<PurchaseAgreement> {
    const settings = await this.getSettings()
    const ref = await generateSequence(PurchaseAgreement, {
      prefix: settings.agreementPrefix || 'AGR',
      year: new Date().getFullYear(),
      padding: 4,
    })
    return PurchaseAgreement.create({
      ref,
      title: data.title.trim(),
      supplierId: data.supplierId,
      agreementType: data.agreementType || 'blanket',
      startDate: data.startDate,
      endDate: data.endDate,
      targetAmount: roundMoney(Number(data.targetAmount || 0)),
      consumedAmount: 0,
      currencyCode: 'TRY',
      paymentTerms: data.paymentTerms?.trim() || 'Net 30 Gün',
      status: 'active',
      notes: data.notes?.trim() || null,
    })
  }
}

export const purchaseEnterpriseService = new PurchaseEnterpriseService()
export default purchaseEnterpriseService
