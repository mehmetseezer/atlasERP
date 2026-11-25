import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import Quotation from '../models/quotation.ts'
import QuotationLine from '../models/quotation_line.ts'
import Partner from '../../base/models/partner.ts'
import PartnerAddress from '../../base/models/partner_address.ts'
import Currency from '../../base/models/currency.ts'
import { sequenceService } from '../../base/services/sequence_service.ts'
import { currencyService } from '../../base/services/currency_service.ts'
import { salesPricingService } from './sales_pricing_service.ts'
import { QuotationStateMachine } from '../domain/quotation_state_machine.ts'
import { CrossCompanyAccessDenied } from '../domain/errors.ts'
import { outboxWorker } from './outbox_worker.ts'
import type { SalesOrderService } from './sales_order_service.ts'
import type SalesOrder from '../models/sales_order.ts'

export interface CreateQuotationDto {
  companyId: number
  partnerId: number
  invoiceAddressId?: number | null
  deliveryAddressId?: number | null
  currencyId: number
  validityDate?: DateTime | null
  notes?: string | null
  termsAndConditions?: string | null
  lines: Array<{
    productId: number
    quantity: number
    uomId?: number | null
    unitPrice?: number | null
    discountValue?: number
    taxId?: number | null
  }>
}

export class QuotationService {
  /**
   * Create a new Quotation with calculated lines and sequence
   */
  async createQuotation(
    dto: CreateQuotationDto,
    ctx?: { companyId?: number },
    externalTrx?: any
  ): Promise<Quotation> {
    const targetCompanyId = ctx?.companyId || dto.companyId

    const handler = async (trx: any) => {
      // 1. Cross-Company FK Invariant Validations
      const partner = await (trx ? Partner.query({ client: trx }) : Partner.query())
        .where('id', dto.partnerId)
        .firstOrFail()

      if (partner.companyId && partner.companyId !== targetCompanyId) {
        throw new CrossCompanyAccessDenied(
          `Cari (Partner #${partner.id}) başka bir şirkete aittir.`
        )
      }

      if (dto.invoiceAddressId) {
        const invAddr = await (trx ? PartnerAddress.query({ client: trx }) : PartnerAddress.query())
          .where('id', dto.invoiceAddressId)
          .firstOrFail()
        if (invAddr.partnerId !== partner.id) {
          throw new CrossCompanyAccessDenied(`Fatura adresi seçilen cariye ait değildir.`)
        }
      }

      if (dto.deliveryAddressId) {
        const delAddr = await (trx ? PartnerAddress.query({ client: trx }) : PartnerAddress.query())
          .where('id', dto.deliveryAddressId)
          .firstOrFail()
        if (delAddr.partnerId !== partner.id) {
          throw new CrossCompanyAccessDenied(`Teslimat adresi seçilen cariye ait değildir.`)
        }
      }

      // 2. Resolve Currency & Rate Preview
      const currency = await (trx ? Currency.query({ client: trx }) : Currency.query())
        .where('id', dto.currencyId)
        .firstOrFail()
      const rateInfo = await currencyService.getRateAtDate(currency.id, undefined, trx)

      // 3. Pre-resolve Pricing for all lines
      const resolvedLines: Array<{ resolved: any }> = []
      let amountUntaxed = 0
      let amountTax = 0

      for (const item of dto.lines) {
        const resolved = await salesPricingService.resolve({
          productId: item.productId,
          quantity: item.quantity,
          uomId: item.uomId,
          partnerId: dto.partnerId,
          currencyId: dto.currencyId,
          companyId: targetCompanyId,
          taxId: item.taxId,
          discountValue: item.discountValue,
          client: trx,
        })

        const unitPrice =
          item.unitPrice !== undefined && item.unitPrice !== null
            ? Number(item.unitPrice)
            : resolved.unitPrice
        const rawSubtotal = resolved.quantity * unitPrice * (1 - resolved.discountValue / 100)
        const priceSubtotal = Math.round(rawSubtotal * 100) / 100
        const priceTax = Math.round(priceSubtotal * (resolved.taxRate / 100) * 100) / 100
        const priceTotal = Math.round((priceSubtotal + priceTax) * 100) / 100

        resolved.unitPrice = unitPrice
        resolved.priceSubtotal = priceSubtotal
        resolved.priceTax = priceTax
        resolved.priceTotal = priceTotal

        amountUntaxed += priceSubtotal
        amountTax += priceTax
        resolvedLines.push({ resolved })
      }

      const totalAmount = Math.round((amountUntaxed + amountTax) * 100) / 100

      // Resolve Sequence inside transaction
      const name = await sequenceService.next('sales.quotation', targetCompanyId, trx)

      const quotation = new Quotation()
      quotation.fill({
        name,
        companyId: targetCompanyId,
        partnerId: dto.partnerId,
        invoiceAddressId: dto.invoiceAddressId ?? null,
        deliveryAddressId: dto.deliveryAddressId ?? null,
        state: 'draft',
        validityDate: dto.validityDate ?? DateTime.now().plus({ days: 30 }),
        currencyId: dto.currencyId,
        quotationCurrencyRate: rateInfo?.rate ? Number(rateInfo.rate) : 1.0,
        quotationCurrencyRateDate: DateTime.now(),
        quotationCurrencyRateSource: 'TCMB_DAILY',
        version: 1,
        notes: dto.notes ?? null,
        termsAndConditions: dto.termsAndConditions ?? null,
        amountUntaxed: Math.round(amountUntaxed * 100) / 100,
        amountTax: Math.round(amountTax * 100) / 100,
        amountTotal: totalAmount,
      })

      quotation.useTransaction(trx)
      await quotation.save()

      let sequence = 10
      for (const { resolved } of resolvedLines) {
        const line = new QuotationLine()
        line.fill({
          quotationId: quotation.id,
          sequence,
          productId: resolved.productId,
          productCode: resolved.productCode,
          name: resolved.productName,
          quantity: resolved.quantity,
          uomId: resolved.uomId,
          uomName: resolved.uomName,
          unitPrice: resolved.unitPrice,
          discountType: 'percentage',
          discountValue: resolved.discountValue,
          taxId: resolved.taxId,
          taxName: resolved.taxName,
          taxRate: resolved.taxRate,
          priceSubtotal: resolved.priceSubtotal,
          priceTax: resolved.priceTax,
          priceTotal: resolved.priceTotal,
        })

        line.useTransaction(trx)
        await line.save()
        sequence += 10
      }

      return quotation
    }

    if (externalTrx) {
      return handler(externalTrx)
    }
    return db.transaction(handler)
  }

  /**
   * Send quotation to customer
   */
  async sendQuotation(quotationId: number): Promise<Quotation> {
    const quotation = await Quotation.findOrFail(quotationId)
    QuotationStateMachine.validateTransition(quotation.state, 'sent')

    quotation.state = 'sent'
    quotation.version += 1
    await quotation.save()

    await outboxWorker.createEvent({
      eventType: 'sales:quotation_sent',
      aggregateType: 'Quotation',
      aggregateId: quotation.id,
      aggregateVersion: quotation.version,
      payload: {
        quotationId: quotation.id,
        name: quotation.name,
        partnerId: quotation.partnerId,
        amountTotal: quotation.amountTotal,
      },
    })

    return quotation
  }

  /**
   * Accept quotation and create linked SalesOrder atomically
   */
  async acceptQuotation(
    quotationId: number,
    salesOrderService: SalesOrderService,
    ctx?: { companyId?: number }
  ): Promise<{ quotation: Quotation; salesOrder: SalesOrder }> {
    return db.transaction(async (trx) => {
      const quotation = await Quotation.query({ client: trx })
        .where('id', quotationId)
        .firstOrFail()

      if (quotation.state === 'accepted' || quotation.salesOrderId) {
        throw new Error(
          `Bu teklif zaten kabul edilmiş ve siparişe (SO #${quotation.salesOrderId}) dönüştürülmüştür.`
        )
      }

      QuotationStateMachine.validateTransition(quotation.state, 'accepted')

      const qLines = await QuotationLine.query({ client: trx }).where('quotation_id', quotation.id)

      // Create SalesOrder from quotation lines
      const salesOrder = await salesOrderService.createFromQuotation(quotation, qLines, trx, ctx)

      quotation.state = 'accepted'
      quotation.salesOrderId = salesOrder.id
      quotation.version += 1
      quotation.useTransaction(trx)
      await quotation.save()

      await outboxWorker.createEvent(
        {
          eventType: 'sales:quotation_accepted',
          aggregateType: 'Quotation',
          aggregateId: quotation.id,
          aggregateVersion: quotation.version,
          payload: {
            quotationId: quotation.id,
            salesOrderId: salesOrder.id,
            partnerId: quotation.partnerId,
            amountTotal: quotation.amountTotal,
          },
        },
        trx
      )

      return { quotation, salesOrder }
    })
  }
}

export const quotationService = new QuotationService()
