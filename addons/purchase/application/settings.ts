/** Satın alma parametreleri, toleranslar ve belge ekranı seçenekleri (Modül Kitapçığı 15.7, 15.10). */
import { NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetPurchaseLookups,
  GetRequisitionLookups,
  GetPurchaseSettings,
  GetSupplierDefaults,
  UpdatePurchaseSettings,
  type PurchaseLookupsDto,
  type PurchaseSettingsDto,
  type PurchaseSettingsInput,
  type SupplierDefaultsDto,
} from '../contracts/index.ts'
import { parsePercent, percentText } from '../domain/purchase.ts'
import { LOCAL_CURRENCY, O_READ, SETTINGS, type PurchaseDeps } from './deps.ts'
import type { SettingsRow } from './rows.ts'

export type PurchaseSettings = Omit<SettingsRow, 'id' | 'company_id' | 'updated_at'>

const DEFAULTS: PurchaseSettings = {
  receipt_on_confirm: 1,
  receipt_tolerance: '0',
  price_tolerance_percent: '0',
  price_tolerance_amount: '0',
  default_bill_policy: 'received',
  reorder_target: 'requisition',
  rfq_min_suppliers: 1,
  rfq_threshold: '0',
  require_award_reason: 1,
  ack_days: 2,
  version: 0,
}

export async function loadSettings(deps: PurchaseDeps): Promise<PurchaseSettings> {
  return (await deps.t.settings.findOne({})) ?? DEFAULTS
}

const toSettings = (s: PurchaseSettings): PurchaseSettingsDto => ({
  receiptOnConfirm: s.receipt_on_confirm === 1,
  receiptTolerance: s.receipt_tolerance,
  priceTolerancePercent: s.price_tolerance_percent,
  priceToleranceAmount: s.price_tolerance_amount,
  defaultBillPolicy: s.default_bill_policy,
  reorderTarget: s.reorder_target,
  rfqMinSuppliers: s.rfq_min_suppliers,
  rfqThreshold: s.rfq_threshold,
  requireAwardReason: s.require_award_reason === 1,
  ackDays: s.ack_days,
  version: s.version,
})

const AMOUNT = /^\d{1,13}(?:[.,]\d{1,2})?$/

function readSettings(input: unknown): PurchaseSettingsInput {
  const r = new InputReader(input)
  const version = r.int('version', { required: true, min: 0 }) ?? 0
  const percent = (path: string) => {
    const v = r.text(path, { max: 6 })
    if (v === undefined) return undefined
    const p = parsePercent(v)
    if (!p) {
      r.issues.push({ path, message: __('0 ile 100 arasında, en çok 2 ondalık') })
      return undefined
    }
    return percentText(p)
  }
  const amount = (path: string) =>
    r.text(path, { pattern: AMOUNT, patternMessage: __('en çok 2 ondalıklı tutar') })?.replace(',', '.') || undefined
  const choice = <T extends string>(path: string, allowed: readonly T[]) => {
    const v = r.text(path)
    if (v === undefined || v === '') return undefined
    if (!allowed.includes(v as T)) {
      r.issues.push({ path, message: __('geçersiz') })
      return undefined
    }
    return v as T
  }
  const out: Record<string, unknown> = { version }
  const put = (k: string, v: unknown) => {
    if (v !== undefined) out[k] = v
  }
  put('receiptOnConfirm', r.bool('receiptOnConfirm'))
  put('receiptTolerance', percent('receiptTolerance'))
  put('priceTolerancePercent', percent('priceTolerancePercent'))
  put('priceToleranceAmount', amount('priceToleranceAmount'))
  put('defaultBillPolicy', choice('defaultBillPolicy', ['received', 'ordered'] as const))
  put('reorderTarget', choice('reorderTarget', ['requisition', 'order'] as const))
  put('rfqMinSuppliers', r.int('rfqMinSuppliers', { min: 1, max: 20 }))
  put('rfqThreshold', amount('rfqThreshold'))
  put('requireAwardReason', r.bool('requireAwardReason'))
  put('ackDays', r.int('ackDays', { min: 0, max: 60 }))
  r.done()
  return out as PurchaseSettingsInput
}

export function settingsQueryHandlers(deps: PurchaseDeps) {
  const settings: QueryHandlerRegistration<Record<string, never>, PurchaseSettingsDto> = {
    query: GetPurchaseSettings,
    access: O_READ,
    handle: async () => toSettings(await loadSettings(deps)),
  }
  const loadLookups = async (): Promise<PurchaseLookupsDto> => {
    const [suppliers, variants, currencies, paymentTerms, incoterms, users, units, withholdings, warehouses] =
      await Promise.all([
        deps.partners.suppliers(),
        deps.products.variants(),
        deps.refs.currencies(),
        deps.refs.paymentTerms(),
        deps.refs.incoterms(),
        deps.refs.users(),
        deps.products.units(),
        deps.refs.withholdings(),
        deps.modules.has('stock') ? deps.warehouses.list() : Promise.resolve([]),
      ])
    return {
      suppliers,
      variants,
      currencies,
      paymentTerms,
      incoterms,
      users,
      units,
      withholdings: withholdings.map((w) => ({ code: w.code, name: w.name })),
      warehouses,
      stockInstalled: deps.modules.has('stock'),
      financeInstalled: deps.modules.has('finance'),
    }
  }
  const lookups: QueryHandlerRegistration<Record<string, never>, PurchaseLookupsDto> = {
    query: GetPurchaseLookups,
    access: O_READ,
    handle: loadLookups,
  }
  // Talep eden çalışanın sipariş görme izni olmayabilir: talep ekranı aynı listeleri bu sorguyla alır.
  const requisitionLookups: QueryHandlerRegistration<Record<string, never>, PurchaseLookupsDto> = {
    query: GetRequisitionLookups,
    access: { permission: 'purchase.requisition.read' },
    handle: loadLookups,
  }
  const defaults: QueryHandlerRegistration<{ supplierId: string }, SupplierDefaultsDto> = {
    query: GetSupplierDefaults,
    access: O_READ,
    validate(input) {
      const r = new InputReader(input)
      const supplierId = r.text('supplierId', { required: true, pattern: ID }) ?? ''
      r.done()
      return { supplierId }
    },
    async handle(input) {
      const s = await deps.partners.get(input.supplierId)
      if (!s) throw new NotFoundError(__('Tedarikçi bulunamadı.'))
      return {
        supplierId: s.id,
        currencyCode: s.currencyCode ?? LOCAL_CURRENCY,
        paymentTermId: s.paymentTermId,
        incoterm: s.incoterm,
        riskStatus: s.riskStatus,
        people: s.people.map((p) => ({ id: p.id, name: p.name })),
      }
    },
  }
  return [settings, lookups, requisitionLookups, defaults]
}

export function settingsCommandHandlers(deps: PurchaseDeps) {
  const update: CommandHandlerRegistration<PurchaseSettingsInput, PurchaseSettingsDto> = {
    command: UpdatePurchaseSettings,
    access: SETTINGS,
    validate: readSettings,
    async handle(input, ctx) {
      const current = await deps.t.settings.findOne({})
      const before = current ?? { ...DEFAULTS }
      if ((current?.version ?? 0) !== input.version)
        throw new ValidationError(__('Ayarlar siz düzenlerken değişti; sayfayı yenileyin.'), [])
      const patch = {
        receipt_on_confirm:
          input.receiptOnConfirm === undefined ? before.receipt_on_confirm : input.receiptOnConfirm ? 1 : 0,
        receipt_tolerance: input.receiptTolerance ?? before.receipt_tolerance,
        price_tolerance_percent: input.priceTolerancePercent ?? before.price_tolerance_percent,
        price_tolerance_amount: input.priceToleranceAmount ?? before.price_tolerance_amount,
        default_bill_policy: input.defaultBillPolicy ?? before.default_bill_policy,
        reorder_target: input.reorderTarget ?? before.reorder_target,
        rfq_min_suppliers: input.rfqMinSuppliers ?? before.rfq_min_suppliers,
        rfq_threshold: input.rfqThreshold ?? before.rfq_threshold,
        require_award_reason:
          input.requireAwardReason === undefined ? before.require_award_reason : input.requireAwardReason ? 1 : 0,
        ack_days: input.ackDays ?? before.ack_days,
        updated_at: ctx.now().toISOString(),
      }
      if (current) await deps.t.settings.updateVersioned({ id: current.id }, input.version, patch)
      else await deps.t.settings.insert({ id: ctx.newId(), company_id: ctx.companyId!, ...patch, version: 1 })
      ctx.audit.resource('purchase.settings', ctx.companyId!)
      return toSettings(await loadSettings(deps))
    },
  }
  return [update]
}
