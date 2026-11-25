import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import SalesOrder from '../models/sales_order.ts'
import SalesOrderLine from '../models/sales_order_line.ts'
import type Quotation from '../models/quotation.ts'
import Partner from '../../base/models/partner.ts'
import PartnerAddress from '../../base/models/partner_address.ts'
import Currency from '../../base/models/currency.ts'
import ProductPricelist from '../../product/models/product_pricelist.ts'
import { sequenceService } from '../../base/services/sequence_service.ts'
import { currencyService } from '../../base/services/currency_service.ts'
import { salesPricingService } from './sales_pricing_service.ts'
import { creditLimitService } from './credit_limit_service.ts'
import { outboxWorker } from './outbox_worker.ts'
import { SalesOrderStateMachine } from '../domain/sales_order_state_machine.ts'
import { CrossCompanyAccessDenied } from '../domain/errors.ts'

export interface CreateSalesOrderDto {
  companyId: number
  partnerId: number
  invoiceAddressId?: number | null
  deliveryAddressId?: number | null
  pricelistId?: number | null
  currencyId: number
  quotationId?: number | null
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

export class SalesOrderService {
  /**
   * Create a new SalesOrder with frozen price snapshots
   */
  async createOrder(
    dto: CreateSalesOrderDto,
    ctx?: { companyId?: number },
    externalTrx?: any
  ): Promise<SalesOrder> {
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

      if (dto.pricelistId) {
        const pricelist = await (
          trx ? ProductPricelist.query({ client: trx }) : ProductPricelist.query()
        )
          .where('id', dto.pricelistId)
          .firstOrFail()
        if (pricelist.companyId && pricelist.companyId !== targetCompanyId) {
          throw new CrossCompanyAccessDenied(`Fiyat listesi bu şirkete ait değildir.`)
        }
      }

      // 2. Resolve Base Company Currency
      const baseCurrencies = await (trx ? Currency.query({ client: trx }) : Currency.query()).where(
        'is_base',
        true
      )
      const companyCurrency =
        baseCurrencies[0] ||
        (await (trx ? Currency.query({ client: trx }) : Currency.query())
          .where('id', dto.currencyId)
          .firstOrFail())
      const orderCurrency = await (trx ? Currency.query({ client: trx }) : Currency.query())
        .where('id', dto.currencyId)
        .firstOrFail()

      // Resolve live FX rate
      const fxInfo = await currencyService.getRateAtDate(orderCurrency.id, undefined, trx)
      const companyCurrencyRate = fxInfo?.rate ? Number(fxInfo.rate) : 1.0

      // 3. Pre-resolve Pricing for all lines in memory
      const resolvedLines: Array<{ resolved: any }> = []
      let amountUntaxed = 0
      let amountTax = 0

      for (const item of dto.lines) {
        const resolved = await salesPricingService.resolve({
          productId: item.productId,
          quantity: item.quantity,
          uomId: item.uomId,
          partnerId: dto.partnerId,
          pricelistId: dto.pricelistId,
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

      // 4. Resolve Sequence inside transaction
      const name = await sequenceService.next('sales.order', targetCompanyId, trx)

      const order = new SalesOrder()
      order.fill({
        name,
        ref: `${targetCompanyId}-${name}`,
        companyId: targetCompanyId,
        partnerId: dto.partnerId,
        contactId: null,
        invoiceAddressId: dto.invoiceAddressId ?? null,
        deliveryAddressId: dto.deliveryAddressId ?? null,
        quotationId: dto.quotationId ?? null,
        pricelistId: dto.pricelistId ?? null,
        currencyId: dto.currencyId,
        companyCurrencyId: companyCurrency.id,
        companyCurrencyRate,
        currencyRateDate: DateTime.now(),
        currencyRateSource: 'TCMB_DAILY',
        state: 'draft',
        status: 'draft',
        dateOrder: DateTime.now(),
        orderDate: DateTime.now().toISODate()!,
        version: 1,
        notes: dto.notes ?? null,
        termsAndConditions: dto.termsAndConditions ?? null,
        amountUntaxed: Math.round(amountUntaxed * 100) / 100,
        amountTax: Math.round(amountTax * 100) / 100,
        amountTotal: totalAmount,
        totalAmount: totalAmount,
      })

      order.useTransaction(trx)
      await order.save()

      let sequence = 10
      for (const { resolved } of resolvedLines) {
        const line = new SalesOrderLine()
        line.fill({
          orderId: order.id,
          salesOrderId: order.id,
          sequence,
          productId: resolved.productId,
          productCode: resolved.productCode,
          name: resolved.productName,
          productName: resolved.productName,
          quantity: resolved.quantity,
          qty: resolved.quantity,
          uomId: resolved.uomId,
          uomName: resolved.uomName,
          unitPrice: resolved.unitPrice,
          discountType: 'percentage',
          discountValue: resolved.discountValue,
          taxId: resolved.taxId,
          taxName: resolved.taxName,
          taxRate: resolved.taxRate,
          priceSubtotal: resolved.priceSubtotal,
          subtotal: resolved.priceSubtotal,
          priceTax: resolved.priceTax,
          priceTotal: resolved.priceTotal,
        })

        line.useTransaction(trx)
        await line.save()
        sequence += 10
      }

      return order
    }

    if (externalTrx) {
      return handler(externalTrx)
    }
    return db.transaction(handler)
  }

  /**
   * Atomically create a SalesOrder from an existing Quotation
   */
  async createFromQuotation(
    quotation: Quotation,
    qLines: any[],
    trx: any,
    ctx?: { companyId?: number }
  ): Promise<SalesOrder> {
    const targetCompanyId = ctx?.companyId || quotation.companyId
    const name = await sequenceService.next('sales.order', targetCompanyId, trx)

    const baseCurrencies = await Currency.query({ client: trx }).where('is_base', true)
    const companyCurrency =
      baseCurrencies[0] ||
      (await Currency.query({ client: trx }).where('id', quotation.currencyId).firstOrFail())
    const fxInfo = await currencyService.getRateAtDate(quotation.currencyId, undefined, trx)
    const companyCurrencyRate = fxInfo?.rate
      ? Number(fxInfo.rate)
      : quotation.quotationCurrencyRate || 1.0

    const order = new SalesOrder()
    order.fill({
      name,
      ref: `${targetCompanyId}-${name}`,
      companyId: targetCompanyId,
      partnerId: quotation.partnerId,
      contactId: null,
      invoiceAddressId: quotation.invoiceAddressId,
      deliveryAddressId: quotation.deliveryAddressId,
      quotationId: quotation.id,
      currencyId: quotation.currencyId,
      companyCurrencyId: companyCurrency.id,
      companyCurrencyRate,
      currencyRateDate: DateTime.now(),
      currencyRateSource: 'TCMB_DAILY',
      state: 'draft',
      status: 'draft',
      dateOrder: DateTime.now(),
      orderDate: DateTime.now().toISODate()!,
      version: 1,
      notes: quotation.notes,
      termsAndConditions: quotation.termsAndConditions,
      amountUntaxed: quotation.amountUntaxed,
      amountTax: quotation.amountTax,
      amountTotal: quotation.amountTotal,
      totalAmount: quotation.amountTotal,
    })

    order.useTransaction(trx)
    await order.save()

    for (const qLine of qLines) {
      const line = new SalesOrderLine()
      line.fill({
        orderId: order.id,
        salesOrderId: order.id,
        sequence: qLine.sequence,
        productId: qLine.productId,
        productCode: qLine.productCode,
        name: qLine.name,
        productName: qLine.name,
        quantity: qLine.quantity,
        qty: qLine.quantity,
        uomId: qLine.uomId,
        uomName: qLine.uomName,
        unitPrice: qLine.unitPrice,
        discountType: 'percentage',
        discountValue: qLine.discountValue,
        taxId: qLine.taxId,
        taxName: qLine.taxName,
        taxRate: qLine.taxRate,
        priceSubtotal: qLine.priceSubtotal,
        subtotal: qLine.priceSubtotal,
        priceTax: qLine.priceTax,
        priceTotal: qLine.priceTotal,
      })

      line.useTransaction(trx)
      await line.save()
    }

    return order
  }

  /**
   * Confirm Sales Order (Commercial Freeze & Transactional Outbox)
   */
  async confirmOrder(
    orderId: number,
    ctx?: { companyId?: number },
    externalTrx?: any
  ): Promise<SalesOrder> {
    const handler = async (trx: any) => {
      const order = await SalesOrder.query({ client: trx })
        .where('id', orderId)
        .preload('lines')
        .firstOrFail()

      if (ctx?.companyId && order.companyId !== ctx.companyId) {
        throw new CrossCompanyAccessDenied(`Bu sipariş şirket bağlamınıza ait değildir.`)
      }

      if (order.state === 'confirmed' || order.status === 'confirmed') {
        throw new Error('Sipariş zaten onaylanmıştır.')
      }

      SalesOrderStateMachine.validateTransition(order.state || order.status || 'draft', 'confirmed')

      // 1. Credit Limit Check
      await creditLimitService.check(
        order.partnerId || order.contactId || 0,
        order.companyId,
        Number(order.amountTotal || order.totalAmount),
        true,
        trx
      )

      // 2. Freeze Live Official FX Rate at confirmation time
      const fxInfo = await currencyService.getRateAtDate(order.currencyId || 1, undefined, trx)
      if (fxInfo?.rate) {
        order.companyCurrencyRate = Number(fxInfo.rate)
      }
      order.currencyRateDate = DateTime.now()
      order.currencyRateSource = 'TCMB_DAILY'

      // 3. Update State & Optimistic Locking version
      order.state = 'confirmed'
      order.status = 'confirmed'
      order.version += 1
      order.useTransaction(trx)
      await order.save()

      // 4. Create Transactional Outbox Event inside the SAME DB Transaction
      await outboxWorker.createEvent(
        {
          eventType: 'sales:order_confirmed',
          aggregateType: 'SalesOrder',
          aggregateId: order.id,
          aggregateVersion: order.version,
          payload: {
            orderId: order.id,
            name: order.name || order.ref,
            companyId: order.companyId,
            partnerId: order.partnerId || order.contactId,
            amountTotal: order.amountTotal || order.totalAmount,
            lines: (order.lines || []).map((l) => ({
              productId: l.productId,
              quantity: l.quantity || l.qty,
              unitPrice: l.unitPrice,
            })),
          },
        },
        trx
      )

      return order
    }

    if (externalTrx) {
      return handler(externalTrx)
    }
    return db.transaction(handler)
  }

  /**
   * Lock Sales Order (Operational & Hard Closure)
   */
  async lockOrder(orderId: number, ctx?: { companyId?: number }): Promise<SalesOrder> {
    const order = await SalesOrder.findOrFail(orderId)
    if (ctx?.companyId && order.companyId !== ctx.companyId) {
      throw new CrossCompanyAccessDenied(`Bu sipariş şirket bağlamınıza ait değildir.`)
    }

    SalesOrderStateMachine.validateTransition(order.state || order.status || 'draft', 'locked')

    order.state = 'locked'
    order.status = 'done'
    order.version += 1
    await order.save()

    return order
  }

  /**
   * Cancel Sales Order
   */
  async cancelOrder(
    orderId: number,
    ctx?: { companyId?: number },
    externalTrx?: any
  ): Promise<SalesOrder> {
    const handler = async (trx: any) => {
      const order = await SalesOrder.query({ client: trx }).where('id', orderId).firstOrFail()

      if (ctx?.companyId && order.companyId !== ctx.companyId) {
        throw new CrossCompanyAccessDenied(`Bu sipariş şirket bağlamınıza ait değildir.`)
      }

      SalesOrderStateMachine.validateTransition(order.state || order.status || 'draft', 'cancelled')

      order.state = 'cancelled'
      order.status = 'cancelled'
      order.version += 1
      order.useTransaction(trx)
      await order.save()

      await outboxWorker.createEvent(
        {
          eventType: 'sales:order_cancelled',
          aggregateType: 'SalesOrder',
          aggregateId: order.id,
          aggregateVersion: order.version,
          payload: {
            orderId: order.id,
            name: order.name || order.ref,
            companyId: order.companyId,
            partnerId: order.partnerId || order.contactId,
          },
        },
        trx
      )

      return order
    }

    if (externalTrx) {
      return handler(externalTrx)
    }
    return db.transaction(handler)
  }
}

export const salesOrderService = new SalesOrderService()
