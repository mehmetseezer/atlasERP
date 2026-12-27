/** Kasa ekranının okudukları: kasalar, durum, çevrim dışı katalog, fiyat ve cari arama. */
import { AuthorizationError, __ } from '@atlas/kernel'
import { ID, InputReader, localDate, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  EcrProviders,
  FISCAL_EARCHIVE,
  FISCAL_MANUAL,
  FindTerminalPartners,
  GetTerminal,
  GetTerminalCatalog,
  ListRegisterLookups,
  ListTerminalRegisters,
  PriceCart,
  type CatalogItemDto,
  type ParkedSaleDto,
  type TerminalRegisterDto,
  type TerminalStateDto,
} from '../contracts/index.ts'
import { membershipOf, stationOf } from './access.ts'
import { INVOICE_LIMIT_PARAMETER, SELL, type Choice, type PosDeps } from './deps.ts'
import { linesOf } from './receipt-store.ts'
import { discountLimitOf, fiscalMode } from './sale.ts'
import { UOM, each, quantity, readRegister } from './sale-input.ts'
import { loadSettings } from './settings.ts'
import { toShift } from './shift.ts'

const readStation = (input: unknown) => {
  const r = new InputReader(input)
  const registerId = readRegister(r)
  r.done()
  return { registerId }
}
/** Göremediği modülün listesi kullanıcıda boş kalır. */
const orEmpty = (load: Promise<Choice[]>) =>
  load.catch((error: unknown): Choice[] => {
    if (error instanceof AuthorizationError) return []
    throw error
  })

export function terminalQueryHandlers(deps: PosDeps) {
  const { t, s } = deps
  const registers: QueryHandlerRegistration<Record<string, never>, TerminalRegisterDto[]> = {
    query: ListTerminalRegisters,
    access: SELL,
    async handle(_input, ctx) {
      const me = ctx.principal?.userId
      const out: TerminalRegisterDto[] = []
      for (const store of await t.stores.find({ active: 1 }, { orderBy: [['name', 'asc']] })) {
        if (!(await membershipOf(t, store, me))) continue
        for (const r of await t.registers.find({ store_id: store.id, active: 1 }, { orderBy: [['code', 'asc']] })) {
          const shift = await t.shifts.findOne({ register_id: r.id, status: 'open' })
          out.push({ id: r.id, label: r.name, storeName: store.name, shift: shift ? { id: shift.id, number: shift.number, mine: shift.cashier_id === me } : null })
        }
      }
      return out
    },
  }

  async function parkedOf(shiftId: string): Promise<ParkedSaleDto[]> {
    const rows = await t.receipts.find({ shift_id: shiftId, status: 'draft' }, { orderBy: [['updated_at', 'desc']] })
    return Promise.all(
      rows.map(async (r) => ({
        id: r.id,
        uuid: r.offline_uuid,
        at: r.sold_at.slice(0, 5),
        note: r.ecr_status ? __('Yazar kasa fişi basılmadı') : r.notes,
        total: r.total ?? '0.00',
        pending: r.ecr_status === 'pending',
        partnerId: r.partner_id,
        partnerName: r.partner_id ? await s.partnerName(r.partner_id) : '',
        lines: (await linesOf(t, r.id)).map((l) => ({ variantId: l.variant_id, name: l.name, uomCode: l.uom_code, qty: l.qty, unitPrice: l.unit_price, discountRate: l.discount_rate, barcode: l.barcode })),
      }))
    )
  }
  const state: QueryHandlerRegistration<{ registerId: string }, TerminalStateDto> = {
    query: GetTerminal,
    access: SELL,
    validate: readStation,
    async handle({ registerId }, ctx) {
      const station = await stationOf(t, ctx, registerId)
      const { register, store, member } = station
      const [shift, settings, limit, invoiceLimit, managers] = await Promise.all([
        t.shifts.findOne({ register_id: register.id, status: 'open' }),
        loadSettings(t.settings),
        discountLimitOf(deps, ctx, station),
        ctx.parameters.require<string | number>(INVOICE_LIMIT_PARAMETER, localDate(ctx.now())),
        t.cashiers.find({ store_id: store.id, role: 'manager', has_pin: 1 }),
      ])
      return {
        register: { id: register.id, code: register.code, name: register.name },
        store: { id: store.id, name: store.name, address: store.address },
        fiscal: fiscalMode(register),
        cardAllowed: register.card_account_id !== '',
        shift: shift ? toShift(shift) : null,
        canSell: !!shift && (shift.cashier_id === ctx.principal?.userId || member.role === 'manager'),
        role: member.role,
        discountLimit: limit,
        invoiceLimit: String(invoiceLimit),
        offlineHours: settings.offlineHours,
        returnWithoutReceipt: settings.returnWithoutReceipt,
        managers: managers.map((m) => ({ id: m.id, name: m.user_name || __('Yönetici') })),
        parked: shift ? await parkedOf(shift.id) : [],
      }
    },
  }
  const catalog: QueryHandlerRegistration<{ registerId: string }, CatalogItemDto[]> = {
    query: GetTerminalCatalog,
    access: SELL,
    validate: readStation,
    handle: async ({ registerId }, ctx) => s.catalog((await stationOf(t, ctx, registerId)).store.pricelist_id, localDate(ctx.now())),
  }
  const price: QueryHandlerRegistration<{ registerId: string; lines: ReadonlyArray<{ variantId: string; uomCode: string; qty: string }> }, ReadonlyArray<{ readonly unitPrice: string; readonly taxRate: string }>> = {
    query: PriceCart,
    access: SELL,
    validate(input) {
      const r = new InputReader(input)
      const value = {
        registerId: readRegister(r),
        lines: each(r, input, 'lines', (l) => ({ variantId: l.text('variantId', { required: true, pattern: ID }) ?? '', uomCode: l.text('uomCode', { required: true, pattern: UOM }) ?? '', qty: quantity(l) })),
      }
      r.done()
      return value
    },
    async handle({ registerId, lines }, ctx) {
      const { store } = await stationOf(t, ctx, registerId)
      const date = localDate(ctx.now())
      return Promise.all(lines.map(async (l) => {
        const { unitPrice, taxRate } = await s.price(l, store.pricelist_id, date)
        return { unitPrice, taxRate }
      }))
    },
  }
  const partners: QueryHandlerRegistration<{ search: string }, Choice[]> = {
    query: FindTerminalPartners,
    access: SELL,
    validate(input) {
      const r = new InputReader(input)
      const search = r.text('search', { max: 60 }) ?? ''
      r.done()
      return { search }
    },
    handle: async ({ search }) => (search.length < 2 ? [] : s.findPartners(search)),
  }
  const lookups: QueryHandlerRegistration<Record<string, never>, { cashboxes: readonly Choice[]; cardAccounts: readonly Choice[]; ecrProviders: readonly Choice[] }> = {
    query: ListRegisterLookups,
    access: { permission: 'pos.register.read' },
    async handle(_input, ctx) {
      const [cashboxes, cardAccounts, providers] = await Promise.all([orEmpty(s.cashboxes()), orEmpty(s.cardAccounts()), ctx.extensions.collect(EcrProviders, {})])
      return {
        cashboxes,
        cardAccounts,
        ecrProviders: [
          { value: FISCAL_EARCHIVE, label: __('Yazar kasa yok, e-Arşiv düzenlenir') },
          { value: FISCAL_MANUAL, label: __('Bağlı olmayan yazar kasa, fiş no elle girilir') },
          ...providers.flat().map((p) => ({ value: p.code, label: p.name })),
        ],
      }
    },
  }
  return [registers, state, catalog, price, partners, lookups]
}
