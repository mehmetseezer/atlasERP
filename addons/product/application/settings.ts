/**
 * Ürün ayarları (Modül Kitapçığı product, "Ayarlar"). Şirket başına tek satır; satır yoksa
 * varsayılanlar geçerlidir. Ürün kodu serisi base numara serilerinden yönetilir.
 */
import { ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetProductSettings,
  ListProductUsers,
  UpdateProductSettings,
  type ProductSettingsDto,
  type ProductSettingsInput,
} from '../contracts/index.ts'
import { READ, SETTINGS, type ProductDeps } from './deps.ts'
import type { SettingsRow } from './rows.ts'

export type ProductSettings = Omit<SettingsRow, 'id' | 'company_id' | 'updated_at'>

const DEFAULTS: ProductSettings = {
  variant_code_pattern: '{kod}',
  default_tax_group_id: null,
  default_uom_code: 'C62',
  internal_barcode_prefix: '200',
  phase_out_purchase: 'block',
  price_notify_user_ids: '',
  obsolete_notify_user_ids: '',
  version: 0,
}

export async function loadSettings(deps: ProductDeps): Promise<ProductSettings> {
  return (await deps.t.settings.findOne({})) ?? DEFAULTS
}

export const idList = (text: string): string[] => text.split(',').filter(Boolean)

export const toSettings = (s: ProductSettings): ProductSettingsDto => ({
  variantCodePattern: s.variant_code_pattern,
  defaultTaxGroupId: s.default_tax_group_id,
  defaultUomCode: s.default_uom_code,
  internalBarcodePrefix: s.internal_barcode_prefix,
  phaseOutPurchase: s.phase_out_purchase,
  priceNotifyUserIds: idList(s.price_notify_user_ids),
  obsoleteNotifyUserIds: idList(s.obsolete_notify_user_ids),
  version: s.version,
})

/** Varyant kodu şablonu: {kod} ve özellik adları ({renk}, {beden}); şablonda olmayan değerler sona eklenir. */
export const PATTERN = /^[A-Za-z0-9ÇĞİÖŞÜçğıöşü{}._-]{3,60}$/

export function settingsQueryHandlers(deps: ProductDeps) {
  const get: QueryHandlerRegistration<Record<string, never>, ProductSettingsDto> = {
    query: GetProductSettings,
    access: READ,
    handle: async () => toSettings(await loadSettings(deps)),
  }
  const users: QueryHandlerRegistration<Record<string, never>, Array<{ id: string; name: string }>> = {
    query: ListProductUsers,
    access: SETTINGS,
    handle: () => deps.refs.users(),
  }
  return [get, users]
}

export function settingsCommandHandlers(deps: ProductDeps) {
  const update: CommandHandlerRegistration<ProductSettingsInput, ProductSettingsDto> = {
    command: UpdateProductSettings,
    access: SETTINGS,
    validate(input) {
      const r = new InputReader(input)
      const version = r.int('version', { required: true, min: 0 }) ?? 0
      const pattern = r.text('variantCodePattern', { required: true, max: 60 }) ?? ''
      if (pattern && (!PATTERN.test(pattern) || !pattern.includes('{kod}')))
        r.issues.push({ path: 'variantCodePattern', message: __('{kod} içermeli; harf, rakam, - . _ ve {özellik}') })
      const defaultTaxGroupId = r.text('defaultTaxGroupId', { pattern: ID })
      const defaultUomCode = r.text('defaultUomCode', { required: true, pattern: /^[A-Z0-9]{1,3}$/ }) ?? ''
      const internalBarcodePrefix =
        r.text('internalBarcodePrefix', {
          required: true,
          pattern: /^2\d{2}$/,
          patternMessage: __('2 ile başlayan 3 hane (200–299, mağaza içi aralık)'),
        }) ?? ''
      const phaseOutPurchase = r.text('phaseOutPurchase') || 'block'
      if (phaseOutPurchase !== 'allow' && phaseOutPurchase !== 'block')
        r.issues.push({ path: 'phaseOutPurchase', message: __('geçersiz') })
      const priceNotifyUserIds = r.list('priceNotifyUserIds', { pattern: ID, max: 20 })
      const obsoleteNotifyUserIds = r.list('obsoleteNotifyUserIds', { pattern: ID, max: 20 })
      r.done()
      return {
        version,
        variantCodePattern: pattern,
        ...(defaultTaxGroupId ? { defaultTaxGroupId } : {}),
        defaultUomCode,
        internalBarcodePrefix,
        phaseOutPurchase: phaseOutPurchase as 'allow' | 'block',
        priceNotifyUserIds,
        obsoleteNotifyUserIds,
      }
    },
    async handle(input, ctx) {
      const issues: Array<{ path: string; message: string }> = []
      if (input.defaultTaxGroupId && !(await deps.t.taxGroups.findOne({ id: input.defaultTaxGroupId })))
        issues.push({ path: 'defaultTaxGroupId', message: __('listede yok') })
      if (!(await deps.units.list()).some((u) => u.code === input.defaultUomCode))
        issues.push({ path: 'defaultUomCode', message: __('birim listesinde yok') })
      const known = new Set((await deps.refs.users()).map((u) => u.id))
      for (const [path, ids] of [
        ['priceNotifyUserIds', input.priceNotifyUserIds],
        ['obsoleteNotifyUserIds', input.obsoleteNotifyUserIds],
      ] as const)
        if (ids.some((id) => !known.has(id))) issues.push({ path, message: __('kullanıcı bulunamadı') })
      if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
      const existing = await deps.t.settings.findOne({})
      const patch = {
        variant_code_pattern: input.variantCodePattern,
        default_tax_group_id: input.defaultTaxGroupId ?? null,
        default_uom_code: input.defaultUomCode,
        internal_barcode_prefix: input.internalBarcodePrefix,
        phase_out_purchase: input.phaseOutPurchase,
        price_notify_user_ids: [...new Set(input.priceNotifyUserIds)].join(','),
        obsolete_notify_user_ids: [...new Set(input.obsoleteNotifyUserIds)].join(','),
        updated_at: ctx.now().toISOString(),
      }
      let version: number
      if (existing) version = await deps.t.settings.updateVersioned({ id: existing.id }, input.version, patch)
      else {
        if (input.version !== 0) throw new ValidationError(__('Ayarlar siz düzenlerken değişti; sayfayı yenileyin.'), [])
        version = 1
        await deps.t.settings.insert({ id: ctx.newId(), company_id: ctx.companyId!, ...patch, version })
      }
      ctx.audit.resource('product.settings', ctx.companyId!)
      return toSettings({ ...patch, version })
    },
  }
  return [update]
}
