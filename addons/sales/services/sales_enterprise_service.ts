import { DateTime } from 'luxon'
import SalesSetting from '../models/sales_setting.ts'
import SalesOrder from '../models/sales_order.ts'
import Quotation from '../models/quotation.ts'
import QuotationLine from '../models/quotation_line.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import SaleSubscription from '../models/sale_subscription.ts'
import Company from '../../base/models/company.ts'
import Currency from '../../base/models/currency.ts'
import Contact from '../../contacts/models/contact.ts'
import partnerSyncService from '../../contacts/services/partner_sync_service.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'
import { roundMoney } from '../../../app/utils/money.ts'

export interface SalesModuleSettings {
  orderPrefix: string
  quotationPrefix: string
  subscriptionPrefix: string
  defaultValidityDays: number
  maxDiscountPercent: number
  enforceCreditLimit: boolean
  autoReserveStock: boolean
  autoCreateDelivery: boolean
  defaultPaymentTerm: string
}

const DEFAULTS: SalesModuleSettings = {
  orderPrefix: 'SO',
  quotationPrefix: 'QT',
  subscriptionPrefix: 'SUB',
  defaultValidityDays: 15,
  maxDiscountPercent: 20,
  enforceCreditLimit: true,
  autoReserveStock: true,
  autoCreateDelivery: true,
  defaultPaymentTerm: '30_days',
}

class SalesEnterpriseService {
  async getSettings(): Promise<SalesModuleSettings> {
    const rows = await SalesSetting.query()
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
      quotationPrefix: str('quotationPrefix', DEFAULTS.quotationPrefix),
      subscriptionPrefix: str('subscriptionPrefix', DEFAULTS.subscriptionPrefix),
      defaultValidityDays: num('defaultValidityDays', DEFAULTS.defaultValidityDays),
      maxDiscountPercent: num('maxDiscountPercent', DEFAULTS.maxDiscountPercent),
      enforceCreditLimit: bool('enforceCreditLimit', DEFAULTS.enforceCreditLimit),
      autoReserveStock: bool('autoReserveStock', DEFAULTS.autoReserveStock),
      autoCreateDelivery: bool('autoCreateDelivery', DEFAULTS.autoCreateDelivery),
      defaultPaymentTerm: str('defaultPaymentTerm', DEFAULTS.defaultPaymentTerm),
    }
  }

  async saveSettings(payload: Record<string, unknown>): Promise<void> {
    for (const [key, raw] of Object.entries(payload)) {
      if (raw === undefined) continue
      const val = typeof raw === 'boolean' ? (raw ? 'true' : 'false') : String(raw ?? '').trim()
      const existing = await SalesSetting.query().where('key', key).first()
      if (existing) {
        existing.value = val
        await existing.save()
      } else {
        await SalesSetting.create({ key, value: val })
      }
    }
  }

  async createQuickQuotation(data: {
    contactId: number
    amountUntaxed?: number
    taxRate?: number
    validityDays?: number
    notes?: string | null
    termsAndConditions?: string | null
    lines?: Array<{
      productId: number
      quantity: number
      unitPrice: number
      discountValue?: number
      taxRate?: number
    }>
  }): Promise<Quotation> {
    const contact = await Contact.findOrFail(data.contactId)
    const { partner } = await partnerSyncService.syncContactToPartner(contact)
    const company = await Company.query().orderBy('id', 'asc').first()
    const currency = await Currency.query().orderBy('id', 'asc').first()
    const settings = await this.getSettings()

    const name = await generateSequence(Quotation, {
      prefix: settings.quotationPrefix || 'QT',
      year: new Date().getFullYear(),
      padding: 4,
      column: 'name',
    })

    const days = Number(data.validityDays || settings.defaultValidityDays || 15)
    const inputLines = (data.lines || []).filter(
      (l) => Number(l.productId) > 0 && Number(l.quantity) > 0
    )

    let totalUntaxed = 0
    let totalTax = 0
    const preparedLines: Array<{
      productId: number
      productCode: string
      name: string
      quantity: number
      unitPrice: number
      discountValue: number
      taxRate: number
      priceSubtotal: number
      priceTax: number
      priceTotal: number
    }> = []

    if (inputLines.length > 0) {
      const prodIds = inputLines.map((l) => Number(l.productId))
      const prods = await ProductTemplate.query().whereIn('id', prodIds)
      const prodMap = new Map(prods.map((p) => [p.id, p]))

      for (const l of inputLines) {
        const prod = prodMap.get(Number(l.productId))
        if (!prod) continue
        const qty = Math.max(0.01, Number(l.quantity))
        const unitPrice = Math.max(0, Number(l.unitPrice ?? prod.price ?? 0))
        const discount = Math.max(0, Math.min(100, Number(l.discountValue || 0)))
        const taxRate = Math.max(0, Number(l.taxRate ?? 20))
        const subtotal = roundMoney(qty * unitPrice * (1 - discount / 100))
        const tax = roundMoney((subtotal * taxRate) / 100)
        totalUntaxed += subtotal
        totalTax += tax
        preparedLines.push({
          productId: prod.id,
          productCode: prod.internalRef || `PRD-${prod.id}`,
          name: prod.name,
          quantity: qty,
          unitPrice,
          discountValue: discount,
          taxRate,
          priceSubtotal: subtotal,
          priceTax: tax,
          priceTotal: roundMoney(subtotal + tax),
        })
      }
    } else {
      const untaxed = roundMoney(Math.max(0, Number(data.amountUntaxed || 0)))
      const taxRate = Number(data.taxRate ?? 20)
      totalUntaxed = untaxed
      totalTax = roundMoney((untaxed * taxRate) / 100)
    }

    const quotation = await Quotation.create({
      name,
      companyId: company?.id || 1,
      partnerId: partner.id,
      state: 'draft',
      validityDate: DateTime.now().plus({ days }),
      currencyId: currency?.id || 1,
      amountUntaxed: roundMoney(totalUntaxed),
      amountTax: roundMoney(totalTax),
      amountTotal: roundMoney(totalUntaxed + totalTax),
      version: 1,
      notes: data.notes?.trim() || null,
      termsAndConditions: data.termsAndConditions?.trim() || null,
    })

    for (const [i, pl] of preparedLines.entries()) {
      await QuotationLine.create({
        quotationId: quotation.id,
        sequence: (i + 1) * 10,
        productId: pl.productId,
        productCode: pl.productCode,
        name: pl.name,
        quantity: pl.quantity,
        uomName: 'Adet',
        unitPrice: pl.unitPrice,
        discountType: 'percentage',
        discountValue: pl.discountValue,
        taxRate: pl.taxRate,
        priceSubtotal: pl.priceSubtotal,
        priceTax: pl.priceTax,
        priceTotal: pl.priceTotal,
      })
    }

    return quotation
  }

  async convertQuotationToSalesOrder(quotationId: number): Promise<SalesOrder> {
    const q = await Quotation.query().where('id', quotationId).preload('partner').firstOrFail()
    const contact =
      (q.partner?.email ? await Contact.query().where('email', q.partner.email).first() : null) ||
      (q.partner?.name ? await Contact.query().where('name', q.partner.name).first() : null) ||
      (await Contact.query().where('is_customer', true).orderBy('id', 'asc').firstOrFail())

    const settings = await this.getSettings()
    const ref = await generateSequence(SalesOrder, {
      prefix: settings.orderPrefix || 'SO',
      year: new Date().getFullYear(),
      padding: 4,
    })

    const so = await SalesOrder.create({
      ref,
      contactId: contact.id,
      orderDate: new Date().toISOString().slice(0, 10),
      status: 'draft',
      totalAmount: Number(q.amountTotal || 0),
      notes: `Tekliften (${q.name}) dönüştürüldü.${q.notes ? ' ' + q.notes : ''}`,
    })

    q.state = 'accepted'
    q.salesOrderId = so.id
    await q.save()
    return so
  }

  async createQuickSubscription(data: {
    customerId: number
    planName: string
    recurringInterval: 'month' | 'year'
    recurringAmount: number
    notes?: string | null
  }): Promise<SaleSubscription> {
    const settings = await this.getSettings()
    const code = await generateSequence(SaleSubscription, {
      prefix: settings.subscriptionPrefix || 'SUB',
      year: new Date().getFullYear(),
      padding: 4,
      column: 'code',
    })

    const now = DateTime.now()
    const end = data.recurringInterval === 'year' ? now.plus({ years: 1 }) : now.plus({ months: 1 })

    return SaleSubscription.create({
      code,
      customerId: data.customerId,
      planName: data.planName.trim(),
      recurringInterval: data.recurringInterval,
      recurringAmount: roundMoney(Math.max(0, Number(data.recurringAmount || 0))),
      currentPeriodStart: now,
      currentPeriodEnd: end,
      nextInvoiceDate: end,
      status: 'active',
      notes: data.notes?.trim() || null,
    })
  }
}

export const salesEnterpriseService = new SalesEnterpriseService()
export default salesEnterpriseService
