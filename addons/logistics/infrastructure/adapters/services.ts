/** Nakliye kurallarının filo, cari, temel veri ve finanstan okuduğu bilgiler; açtığı faturalar. */
import { AuthorizationError, NotFoundError, __ } from '@atlas/kernel'
import { withInputLabels, type CommandBus, type QueryBus } from '@atlas/sdk'
import { GetCompany, GetCompanyLogo, GetWithholdingLimit, ListTaxes } from '@atlas/addon-base/contracts'
import { GetPartner } from '@atlas/addon-contacts/contracts'
import { CreateInvoiceDraft, CreateVendorBillDraft, GetInvoice, GetVendorBill, ListVendorBills } from '@atlas/addon-finance/contracts'
import { GetDriver, GetVehicle, ListActiveVehicles, ListCompliances, ListDrivers } from '@atlas/addon-fleet/contracts'
import type { InvoiceDraft, LogisticsServices } from '../../application/deps.ts'

export interface Buses {
  readonly queries: QueryBus
  readonly commands: CommandBus
}

/** Görme izni olmayan ya da silinmiş kayıt bilinmiyor sayılır. */
async function readable<T>(load: () => Promise<T>): Promise<T | undefined> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError || error instanceof NotFoundError) return undefined
    throw error
  }
}

async function draft({ queries, commands }: Buses, kind: 'sale' | 'purchase', input: InvoiceDraft): Promise<string> {
  const source = { module: 'logistics', ...input.source }
  const taxes = await queries.ask(ListTaxes, { type: 'vat', date: input.date })
  // Orana uyan KDV bulunamazsa satır vergisiz açılır; taslakta düzeltilir.
  const tax = input.vatRate ? taxes.find((x) => x.isActive && x.scope !== (kind === 'sale' ? 'purchase' : 'sale') && !x.exemptionCode && x.rate.numerator * 100 === input.vatRate * x.rate.denominator) : undefined
  const body = {
    partnerId: input.partnerId,
    currencyCode: 'TRY',
    invoiceDate: input.date,
    source,
    idempotencyKey: input.idempotencyKey,
    notes: input.notes,
    lines: input.lines.map((l) => ({
      description: l.description,
      qty: '1',
      unitPrice: l.net,
      accountRole: kind === 'sale' ? ('service' as const) : ('service_cost' as const),
      ...(tax ? { taxIds: [tax.id], ...(l.withholdingCode ? { withholdingCode: l.withholdingCode } : {}) } : {}),
      source: { ...source, lineId: l.workId },
    })),
  }
  try {
    return await withInputLabels({ partnerId: __('Cari'), 'lines[].unitPrice': __('Tutar'), 'lines[].withholdingCode': __('Nakliye tevkifat kodu') }, async () =>
      (await (kind === 'sale' ? commands.dispatch(CreateInvoiceDraft, body) : commands.dispatch(CreateVendorBillDraft, body))).id
    )
  } catch (error) {
    if (!(error instanceof AuthorizationError)) throw error
    throw new AuthorizationError(
      kind === 'sale' ? __('Bunun için rolünüzde fatura oluşturma (finance.invoice.create) ve ürünleri görme (product.product.read) izni de olmalı.') : __('Bunun için rolünüzde satıcı faturası oluşturma (finance.vendor-bill.create) ve ürünleri görme (product.product.read) izni de olmalı.'),
      { cause: error }
    )
  }
}

export const logisticsServices = (bus: () => Buses): LogisticsServices => ({
  async vehicle(id) {
    const v = await readable(() => bus().queries.ask(GetVehicle, { id }))
    return v && { plate: v.plate, capacityKg: v.capacityKg, active: v.status === 'active' }
  },
  async driver(id) {
    const d = await readable(() => bus().queries.ask(GetDriver, { id }))
    return d && { name: d.name, phone: d.phone, licenseValidTo: d.licenseValidTo, active: d.active }
  },
  compliances: (vehicleId) => readable(async () => (await bus().queries.ask(ListCompliances, {})).filter((c) => c.vehicleId === vehicleId)),
  activeVehicles: async () => ((await readable(() => bus().queries.ask(ListActiveVehicles, {}))) ?? []).map((v) => ({ value: v.id, label: v.plate })),
  activeDrivers: async () => ((await readable(() => bus().queries.ask(ListDrivers, {}))) ?? []).filter((d) => d.active).map((d) => ({ value: d.id, label: d.name })),
  partnerName: async (id) => (await readable(() => bus().queries.ask(GetPartner, { id })))?.name ?? '',
  company: () => bus().queries.ask(GetCompany, {}),
  companyLogo: async () => (await bus().queries.ask(GetCompanyLogo, {})) ?? undefined,
  withholdingLimit: async (date) => (await bus().queries.ask(GetWithholdingLimit, { date }))?.amount ?? null,
  draftInvoice: (kind, input) => draft(bus(), kind, input),
  async incomingBills(partnerId) {
    const bills = (await readable(() => bus().queries.ask(ListVendorBills, { partnerId, type: 'purchase' }))) ?? []
    return bills
      .filter((b) => b.status !== 'cancelled' && b.currencyCode === 'TRY' && (!b.source || b.source.module === 'edocument'))
      .map((b) => ({ id: b.id, number: b.supplierInvoiceNo || b.number, date: b.invoiceDate, net: b.totals.subtotal, posted: b.status === 'posted' }))
  },
  async invoiceExists(kind, id) {
    try {
      const invoice = await (kind === 'sale' ? bus().queries.ask(GetInvoice, { id }) : bus().queries.ask(GetVendorBill, { id }))
      return invoice.status !== 'cancelled'
    } catch (error) {
      if (error instanceof NotFoundError) return false
      // Faturayı göremeyen kullanıcı için fatura var sayılır.
      if (error instanceof AuthorizationError) return true
      throw error
    }
  },
})
