import { DateTime } from 'luxon'
import SalesSetting from '../models/sales_setting.ts'
import SalesOrder from '../models/sales_order.ts'
import Quotation from '../models/quotation.ts'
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
    amountUntaxed: number
    taxRate?: number
    validityDays?: number
    notes?: string | null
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

    const untaxed = roundMoney(Math.max(0, Number(data.amountUntaxed || 0)))
    const taxRate = Number(data.taxRate ?? 20)
    const tax = roundMoney((untaxed * taxRate) / 100)
    const total = roundMoney(untaxed + tax)
    const days = Number(data.validityDays || settings.defaultValidityDays || 15)

    return Quotation.create({
      name,
      companyId: company?.id || 1,
      partnerId: partner.id,
      state: 'draft',
      validityDate: DateTime.now().plus({ days }),
      currencyId: currency?.id || 1,
      amountUntaxed: untaxed,
      amountTax: tax,
      amountTotal: total,
      version: 1,
      notes: data.notes?.trim() || null,
    })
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
