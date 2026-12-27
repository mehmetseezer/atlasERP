/** Filo kurallarının başka modüllerden okuduğu bilgiler ve açtığı fatura. contacts, hr, assets ve finance isteğe bağlıdır. */
import { AuthorizationError, NotFoundError, __ } from '@atlas/kernel'
import { withInputLabels, type CommandBus, type QueryBus } from '@atlas/sdk'
import { ListAssets } from '@atlas/addon-assets/contracts'
import { ListTaxes } from '@atlas/addon-base/contracts'
import { ListPartners } from '@atlas/addon-contacts/contracts'
import { CreateVendorBillDraft, GetVendorBill } from '@atlas/addon-finance/contracts'
import { GetDepartment, ListDepartments, ListEmployees } from '@atlas/addon-hr/contracts'
import type { BillDraft, Choice, FleetServices } from '../../application/deps.ts'
import { CURRENCY, netOf } from '../../domain/costs.ts'

export interface Buses {
  readonly queries: QueryBus
  readonly commands: CommandBus
  ready(module: 'contacts' | 'hr' | 'assets' | 'finance'): boolean
}

const label = (d: { readonly id: string; readonly code: string; readonly name: string }): Choice => ({ value: d.id, label: `${d.code} · ${d.name}` })

/** Orana uyan alış KDV'si bulunamazsa satır vergisiz ve KDV dahil tutarla açılır; taslakta düzeltilir. */
async function draftBill({ queries, commands }: Buses, bill: BillDraft): Promise<string> {
  const taxes = await queries.ask(ListTaxes, { type: 'vat', date: bill.date })
  const tax = bill.vatRate ? taxes.find((x) => x.isActive && x.scope !== 'sale' && !x.exemptionCode && x.rate.numerator * 100 === bill.vatRate * x.rate.denominator) : undefined
  const source = { module: 'fleet', ...bill.source }
  try {
    const created = await withInputLabels({ 'partnerId': __('Tedarikçi'), 'lines[].unitPrice': __('Tutar'), 'invoiceDate': __('Tarih') }, () =>
      commands.dispatch(CreateVendorBillDraft, {
        partnerId: bill.partnerId,
        currencyCode: CURRENCY,
        invoiceDate: bill.date,
        source,
        idempotencyKey: bill.idempotencyKey,
        notes: bill.notes,
        lines: [{ description: bill.description, qty: '1', unitPrice: tax ? netOf(bill.gross, bill.vatRate) : bill.gross, ...(tax ? { taxIds: [tax.id] } : {}), source: { ...source, lineId: bill.source.id } }],
      })
    )
    return created.id
  } catch (error) {
    if (error instanceof AuthorizationError) throw new AuthorizationError(__('Bunun için rolünüzde "Satıcı faturası taslağı aç" (finance.vendor-bill.create) izni de olmalı.'), { cause: error })
    throw error
  }
}

async function billExists({ queries }: Buses, id: string): Promise<boolean> {
  try {
    return (await queries.ask(GetVendorBill, { id })).status !== 'cancelled'
  } catch (error) {
    if (error instanceof NotFoundError) return false
    // Faturayı göremeyen kullanıcı için fatura var sayılır.
    if (error instanceof AuthorizationError) return true
    throw error
  }
}

export const fleetServices = (bus: () => Buses): FleetServices => ({
  choices(source) {
    const { queries, ready } = bus()
    if (source === 'partner') return ready('contacts') ? async () => (await queries.ask(ListPartners, {})).map(label) : undefined
    if (source === 'asset') return ready('assets') ? async () => (await queries.ask(ListAssets, {})).map(label) : undefined
    if (!ready('hr')) return undefined
    return source === 'department' ? async () => (await queries.ask(ListDepartments, {})).map(label) : async () => (await queries.ask(ListEmployees, {})).map((e) => label({ id: e.id, code: e.number, name: e.name }))
  },
  async costCenter(departmentId) {
    if (!bus().ready('hr')) return ''
    try {
      return (await bus().queries.ask(GetDepartment, { id: departmentId })).costCenter
    } catch (error) {
      if (error instanceof NotFoundError || error instanceof AuthorizationError) return ''
      throw error
    }
  },
  bills: () => (bus().ready('finance') ? { draft: (bill) => draftBill(bus(), bill), exists: (id) => billExists(bus(), id) } : undefined),
})
