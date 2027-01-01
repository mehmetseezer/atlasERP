/**
 * Müşteri ticari ayarları, kayıp nedenleri, satış ayarları ve belge ekranının seçenek listeleri
 * (Modül Kitapçığı sales, "Ana veriler", "Kurulum" ve "Ayarlar").
 */
import { NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetCustomerDefaults,
  GetCustomerTerms,
  GetSalesLookups,
  GetSalesSettings,
  ListCustomerTerms,
  ListLostReasons,
  SaveCustomerTerms,
  SaveLostReason,
  UpdateSalesSettings,
  type CustomerDefaultsDto,
  type CustomerTermsDto,
  type InvoicePolicyDto,
  type LostReasonDto,
  type SalesLookupsDto,
  type SalesSettingsDto,
} from '../contracts/index.ts'
import { parsePercent, percentText } from '../domain/sales.ts'
import { LOCAL_CURRENCY, O_READ, Q_READ, SETTINGS, TERMS, type SalesDeps } from './deps.ts'
import type { CustomerTermsRow, LostReasonRow, SettingsRow } from './rows.ts'

export type SalesSettings = Omit<SettingsRow, 'id' | 'company_id' | 'updated_at'>

const DEFAULTS: SalesSettings = {
  quotation_validity_days: 30,
  default_invoice_policy: 'ordered',
  discount_levels: 3,
  credit_check: 'block',
  delivery_tolerance: '0',
  show_margin: 1,
  deliver_without_stock: 0,
  follow_up_days: 3,
  version: 0,
}

export async function loadSettings(deps: SalesDeps): Promise<SalesSettings> {
  return (await deps.t.settings.findOne({})) ?? DEFAULTS
}

export const customerTermsRow = (deps: SalesDeps, customerId: string) =>
  deps.t.terms.findOne({ customer_id: customerId })

const toSettings = (s: SalesSettings): SalesSettingsDto => ({
  quotationValidityDays: s.quotation_validity_days,
  defaultInvoicePolicy: s.default_invoice_policy,
  discountLevels: s.discount_levels as 1 | 2 | 3,
  creditCheck: s.credit_check,
  deliveryTolerance: s.delivery_tolerance,
  showMargin: s.show_margin === 1,
  deliverWithoutStock: s.deliver_without_stock === 1,
  followUpDays: s.follow_up_days,
  version: s.version,
})

const toTerms = (customerId: string, t: CustomerTermsRow | undefined): CustomerTermsDto => ({
  customerId,
  pricelistId: t?.pricelist_id ?? null,
  maxDiscount: t?.max_discount ?? null,
  invoicePolicy: t?.invoice_policy ?? null,
  notes: t?.notes ?? '',
  version: t?.version ?? 0,
})

const toReason = (r: LostReasonRow): LostReasonDto => ({
  id: r.id,
  code: r.code,
  name: r.name,
  isActive: r.is_active === 1,
  version: r.version,
})

const policy = (r: InputReader, path: string, required: boolean): InvoicePolicyDto | undefined => {
  const v = r.text(path, { required })
  if (!v) return undefined
  if (v !== 'ordered' && v !== 'delivered') {
    r.issues.push({ path, message: __('geçersiz') })
    return undefined
  }
  return v
}

export function setupQueryHandlers(deps: SalesDeps) {
  const settings: QueryHandlerRegistration<Record<string, never>, SalesSettingsDto> = {
    query: GetSalesSettings,
    access: O_READ,
    handle: async () => toSettings(await loadSettings(deps)),
  }
  const terms: QueryHandlerRegistration<Record<string, never>, CustomerTermsDto[]> = {
    query: ListCustomerTerms,
    access: O_READ,
    handle: async () => (await deps.t.terms.find({})).map((t) => toTerms(t.customer_id, t)),
  }
  const getTerms: QueryHandlerRegistration<{ customerId: string }, CustomerTermsDto> = {
    query: GetCustomerTerms,
    access: O_READ,
    handle: async (input) => toTerms(input.customerId, await customerTermsRow(deps, input.customerId)),
  }
  const reasons: QueryHandlerRegistration<{ includeInactive?: boolean }, LostReasonDto[]> = {
    query: ListLostReasons,
    access: Q_READ,
    handle: async (input) =>
      (await deps.t.lostReasons.find({}, { orderBy: [['name', 'asc']] }))
        .filter((r) => input?.includeInactive || r.is_active === 1)
        .map(toReason),
  }
  const lookups: QueryHandlerRegistration<Record<string, never>, SalesLookupsDto> = {
    query: GetSalesLookups,
    access: O_READ,
    async handle() {
      const [customers, variants, pricelists, currencies, paymentTerms, incoterms, users, lost, units, warehouses] =
        await Promise.all([
          deps.partners.customers(),
          deps.products.variants(),
          deps.products.pricelists(),
          deps.refs.currencies(),
          deps.refs.paymentTerms(),
          deps.refs.incoterms(),
          deps.refs.users(),
          deps.t.lostReasons.find({ is_active: 1 }, { orderBy: [['name', 'asc']] }),
          deps.products.units(),
          deps.modules.has('stock') ? deps.stock.warehouses() : undefined,
        ])
      return {
        customers,
        variants,
        pricelists,
        currencies,
        paymentTerms,
        incoterms,
        users,
        lostReasons: lost.map((r) => ({ id: r.id, name: r.name })),
        units,
        warehouses: warehouses ?? [],
      }
    },
  }
  const defaults: QueryHandlerRegistration<{ customerId: string }, CustomerDefaultsDto> = {
    query: GetCustomerDefaults,
    access: O_READ,
    async handle(input) {
      const c = await deps.partners.get(input.customerId)
      if (!c) throw new NotFoundError(__('Cari bulunamadı.'))
      const terms = await customerTermsRow(deps, c.id)
      const pick = (type: string) =>
        (
          c.addresses.find((a) => a.type === type && a.isDefault) ??
          c.addresses.find((a) => a.type === type) ??
          c.addresses[0]
        )?.id ?? null
      return {
        customerId: c.id,
        currencyCode: c.currencyCode ?? LOCAL_CURRENCY,
        paymentTermId: c.paymentTermId,
        incoterm: c.incoterm,
        salesRepUserId: c.salesRepUserId,
        pricelistId: terms?.pricelist_id ?? null,
        invoiceAddressId: pick('invoice'),
        deliveryAddressId: pick('delivery'),
        addresses: c.addresses.map((a) => ({ id: a.id, type: a.type, text: a.text })),
        people: c.people.map((p) => ({ id: p.id, name: p.name })),
        riskStatus: c.riskStatus,
      }
    },
  }
  return [settings, terms, getTerms, reasons, lookups, defaults]
}

export function setupCommandHandlers(deps: SalesDeps) {
  const saveTerms: CommandHandlerRegistration<
    {
      customerId: string
      pricelistId?: string
      maxDiscount?: string
      invoicePolicy?: InvoicePolicyDto
      notes?: string
    },
    CustomerTermsDto
  > = {
    command: SaveCustomerTerms,
    access: TERMS,
    validate(input) {
      const r = new InputReader(input)
      const customerId = r.text('customerId', { required: true, pattern: ID }) ?? ''
      const pricelistId = r.text('pricelistId', { pattern: ID })
      const maxDiscount = r.text('maxDiscount', { max: 6 })
      if (maxDiscount && !parsePercent(maxDiscount))
        r.issues.push({ path: 'maxDiscount', message: __('0 ile 100 arasında, en çok 2 ondalık') })
      const invoicePolicy = policy(r, 'invoicePolicy', false)
      const notes = r.text('notes', { max: 1000 })
      r.done()
      return {
        customerId,
        ...(pricelistId ? { pricelistId } : {}),
        ...(maxDiscount ? { maxDiscount: percentText(parsePercent(maxDiscount)!) } : {}),
        ...(invoicePolicy ? { invoicePolicy } : {}),
        ...(notes ? { notes } : {}),
      }
    },
    async handle(input, ctx) {
      const customer = await deps.partners.get(input.customerId)
      if (!customer || !customer.isCustomer)
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'customerId', message: __('müşteri bulunamadı') }])
      if (input.pricelistId && !(await deps.products.pricelists()).some((p) => p.id === input.pricelistId))
        throw new ValidationError(__('Geçersiz girdi'), [
          { path: 'pricelistId', message: __('etkin fiyat listesi bulunamadı') },
        ])
      const now = ctx.now().toISOString()
      const patch = {
        pricelist_id: input.pricelistId ?? null,
        max_discount: input.maxDiscount ?? null,
        invoice_policy: input.invoicePolicy ?? null,
        notes: input.notes ?? '',
        updated_at: now,
      }
      const existing = await customerTermsRow(deps, customer.id)
      if (existing) {
        await deps.t.terms.update({ id: existing.id }, { ...patch, version: existing.version + 1 })
      } else {
        await deps.t.terms.insert({
          id: ctx.newId(),
          company_id: ctx.companyId!,
          customer_id: customer.id,
          ...patch,
          version: 1,
          created_at: now,
        })
      }
      ctx.audit.resource('sales.customer-terms', customer.id)
      return toTerms(customer.id, await customerTermsRow(deps, customer.id))
    },
  }

  const saveReason: CommandHandlerRegistration<
    { id?: string; version?: number; code: string; name: string; isActive?: boolean },
    LostReasonDto
  > = {
    command: SaveLostReason,
    access: SETTINGS,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { pattern: ID })
      const version = r.int('version', { min: 1 })
      const code =
        r.text('code', {
          required: true,
          max: 20,
          pattern: /^[A-Z0-9_-]+$/,
          patternMessage: __('büyük harf, rakam, - _'),
        }) ?? ''
      const name = r.text('name', { required: true, max: 100 }) ?? ''
      const isActive = r.bool('isActive') ?? true
      if (id && version === undefined) r.issues.push({ path: 'version', message: __('zorunlu') })
      r.done()
      return { ...(id ? { id, version: version! } : {}), code, name, isActive }
    },
    async handle(input, ctx) {
      const clash = await deps.t.lostReasons.findOne({ code: input.code })
      if (clash && clash.id !== input.id)
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
      const now = ctx.now().toISOString()
      if (input.id) {
        const row = await deps.t.lostReasons.lockForUpdate({ id: input.id })
        if (!row) throw new NotFoundError(__('Kayıp nedeni bulunamadı.'))
        await deps.t.lostReasons.updateVersioned({ id: row.id }, input.version!, {
          code: input.code,
          name: input.name,
          is_active: input.isActive === false ? 0 : 1,
          updated_at: now,
        })
        ctx.audit.resource('sales.lost-reason', row.id)
        return toReason((await deps.t.lostReasons.findOne({ id: row.id }))!)
      }
      const row: LostReasonRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        code: input.code,
        name: input.name,
        is_active: input.isActive === false ? 0 : 1,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.t.lostReasons.insert(row)
      ctx.audit.resource('sales.lost-reason', row.id)
      return toReason(row)
    },
  }

  const updateSettings: CommandHandlerRegistration<
    Omit<SalesSettingsDto, 'version' | 'followUpDays'> & { version: number; followUpDays?: number },
    SalesSettingsDto
  > = {
    command: UpdateSalesSettings,
    access: SETTINGS,
    validate(input) {
      const r = new InputReader(input)
      const version = r.int('version', { required: true, min: 0 }) ?? 0
      const quotationValidityDays = r.int('quotationValidityDays', { required: true, min: 1, max: 365 }) ?? 30
      const defaultInvoicePolicy = policy(r, 'defaultInvoicePolicy', true) ?? 'ordered'
      const discountLevels = (r.int('discountLevels', { required: true, min: 1, max: 3 }) ?? 3) as 1 | 2 | 3
      const creditCheck = r.text('creditCheck', { required: true }) ?? 'block'
      if (!['off', 'warn', 'block'].includes(creditCheck)) r.issues.push({ path: 'creditCheck', message: __('geçersiz') })
      const tolerance = r.text('deliveryTolerance') || '0'
      if (!parsePercent(tolerance)) r.issues.push({ path: 'deliveryTolerance', message: __('0 ile 100 arasında') })
      const showMargin = r.bool('showMargin') ?? false
      const deliverWithoutStock = r.bool('deliverWithoutStock') ?? false
      const followUpDays = r.int('followUpDays', { min: 1, max: 90 })
      r.done()
      return {
        version,
        quotationValidityDays,
        defaultInvoicePolicy,
        discountLevels,
        creditCheck: creditCheck as 'off' | 'warn' | 'block',
        deliveryTolerance: percentText(parsePercent(tolerance)!),
        showMargin,
        deliverWithoutStock,
        ...(followUpDays === undefined ? {} : { followUpDays }),
      }
    },
    async handle(input, ctx) {
      const existing = await deps.t.settings.findOne({})
      const patch = {
        quotation_validity_days: input.quotationValidityDays,
        default_invoice_policy: input.defaultInvoicePolicy,
        discount_levels: input.discountLevels,
        credit_check: input.creditCheck,
        delivery_tolerance: input.deliveryTolerance,
        show_margin: input.showMargin ? 1 : 0,
        deliver_without_stock: input.deliverWithoutStock ? 1 : 0,
        follow_up_days: input.followUpDays ?? existing?.follow_up_days ?? DEFAULTS.follow_up_days,
        updated_at: ctx.now().toISOString(),
      }
      let version: number
      if (existing) version = await deps.t.settings.updateVersioned({ id: existing.id }, input.version, patch)
      else {
        if (input.version !== 0) throw new ValidationError(__('Ayarlar siz düzenlerken değişti; sayfayı yenileyin.'), [])
        version = 1
        await deps.t.settings.insert({ id: ctx.newId(), company_id: ctx.companyId!, ...patch, version })
      }
      ctx.audit.resource('sales.settings', ctx.companyId!)
      return toSettings({ ...patch, version })
    },
  }

  return [saveTerms, saveReason, updateSettings]
}
