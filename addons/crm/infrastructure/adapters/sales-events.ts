/**
 * Satış olaylarının CRM'deki iş kuralları (Modül Kitapçığı crm, iş kuralı 3 ve 6). Teklif kazanılınca fırsatın
 * kazanılması üretilen opportunity-events.ts içindedir; buradakiler birden çok kayda bakan kurallardır.
 */
import type { ConsumerContext, SubscriberRegistry } from '@atlas/sdk'
import { GetPartner, UpdatePartner, type PartnerInput } from '@atlas/addon-contacts/contracts'
import {
  GetQuotation,
  ListLostReasons as ListSalesLostReasons,
  ListQuotations,
  OrderConfirmedV1,
  parseOrderConfirmedV1,
  parseQuotationLostV1,
  parseQuotationRevisedV1,
  QuotationLostV1,
  QuotationRevisedV1,
} from '@atlas/addon-sales/contracts'
import { ApplyOpportunityEvent } from '../../application/opportunity-events.ts'
import { CreateLostReason, ListLostReasons } from '../../contracts/index.ts'

const same = (a: string, b: string) => a.toLocaleLowerCase('tr-TR') === b.toLocaleLowerCase('tr-TR')

/** Satışın kayıp nedeninin CRM'deki karşılığı: kodu ya da adı aynı olan; yoksa açılır. */
async function lostReason(ctx: ConsumerContext, salesReasonId: string): Promise<string | undefined> {
  const source = (await ctx.queries.ask(ListSalesLostReasons, { includeInactive: true })).find((r) => r.id === salesReasonId)
  if (!source) return undefined
  const known = await ctx.queries.ask(ListLostReasons, {})
  const found = known.find((r) => same(r.code, source.code)) ?? known.find((r) => same(r.name, source.name))
  return (found ?? (await ctx.commands.dispatch(CreateLostReason, { code: source.code, name: source.name, isActive: true }))).id
}

export function registerSalesEvents(subscribe: SubscriberRegistry): void {
  subscribe.register({
    name: 'crm.opportunity-quotation-lost',
    event: QuotationLostV1,
    async handle({ payload }, ctx) {
      const e = parseQuotationLostV1(payload)
      if (!e.opportunityRef) return
      // Fırsat ancak bütün teklifleri kapanıp hiçbiri kazanılmadıysa kaybedilir.
      const quotations = await ctx.queries.ask(ListQuotations, { source: e.opportunityRef })
      if (quotations.some((q) => ['draft', 'sent', 'won'].includes(q.status))) return
      const [reason, quotation] = [await lostReason(ctx, e.reasonId), await ctx.queries.ask(GetQuotation, { id: e.quotationId })]
      await ctx.commands.dispatch(ApplyOpportunityEvent, {
        event: QuotationLostV1.name,
        where: { id: e.opportunityRef, status: 'quoted' },
        set: { ...(reason ? { lost_reason_id: reason } : {}), ...(quotation.lostNote ? { lost_note: quotation.lostNote } : {}) },
        transition: 'lose',
      })
    },
  })
  subscribe.register({
    name: 'crm.opportunity-quotation-revised',
    event: QuotationRevisedV1,
    async handle({ payload }, ctx) {
      const e = parseQuotationRevisedV1(payload)
      if (!e.opportunityRef) return
      // Fırsat her zaman geçerli sürümü gösterir; başka bir teklife bağlandıysa dokunulmaz.
      await ctx.commands.dispatch(ApplyOpportunityEvent, {
        event: QuotationRevisedV1.name,
        where: { id: e.opportunityRef, quotation_id: e.previousId },
        set: { quotation_id: e.quotationId },
      })
    },
  })
  subscribe.register({
    name: 'crm.prospect-order-confirmed',
    event: OrderConfirmedV1,
    async handle({ payload }, ctx) {
      const { customerId } = parseOrderConfirmedV1(payload)
      const p = await ctx.queries.ask(GetPartner, { id: customerId })
      if (!p.roles.includes('prospect')) return
      await ctx.commands.dispatch(UpdatePartner, {
        id: p.id,
        version: p.version,
        code: p.code,
        kind: p.kind,
        name: p.name,
        shortName: p.shortName,
        countryCode: p.countryCode,
        taxNumber: p.taxNumber,
        nationalId: p.nationalId,
        foreignTaxId: p.foreignTaxId,
        roles: [...new Set(p.roles.map((r) => (r === 'prospect' ? 'customer' : r)))],
        email: p.email,
        phone: p.phone,
        website: p.website,
        mersisNo: p.mersisNo,
        notes: p.notes,
        isDesignatedBuyer: p.isDesignatedBuyer,
        isActive: p.isActive,
        ...given({
          taxOfficeId: p.taxOfficeId,
          groupId: p.groupId,
          salesRepUserId: p.salesRepUserId,
          currencyCode: p.currencyCode,
          paymentTermCustomerId: p.paymentTermCustomerId,
          paymentTermSupplierId: p.paymentTermSupplierId,
          incoterm: p.incoterm,
        }),
      })
    },
  })
}

/** Boş bağlantılar gönderilmez. */
const given = (values: Readonly<Record<string, string | null>>) =>
  Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null)) as Partial<PartnerInput>
