/**
 * Cari ayarları (Modül Kitapçığı contacts, "Ayarlar" ve "Bildirimler"). Şirket başına tek satır;
 * satır yoksa varsayılanlar geçerlidir.
 */
import { Money, ValidationError, __ } from '@atlas/kernel'
import {
  ID,
  InputReader,
  type CommandHandlerRegistration,
  type HandlerContext,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import { GetContactsSettings, UpdateContactsSettings, type ContactsSettingsDto } from '../contracts/index.ts'
import type { ReferenceData } from './ports/reference-data.ts'
import type { ContactsTables, SettingsRow } from './rows.ts'

/** partners.ts'teki ContactsDeps ile aynı yapı; döngüsel import olmasın diye burada tanımlı. */
interface ContactsDeps {
  readonly t: ContactsTables
  readonly refs: ReferenceData
}

const DEFAULTS: Omit<SettingsRow, 'id' | 'company_id' | 'updated_at'> = {
  require_phone: 0,
  require_email: 0,
  duplicate_by_name: 1,
  duplicate_by_phone: 1,
  duplicate_by_email: 1,
  default_credit_limit: null,
  default_credit_currency: null,
  risk_behavior: 'warn',
  risk_notify_user_ids: '',
  duplicate_owner_user_id: null,
  version: 0,
}

export type ContactsSettings = Omit<SettingsRow, 'id' | 'company_id' | 'updated_at'>

export async function loadSettings(deps: ContactsDeps): Promise<ContactsSettings> {
  return (await deps.t.settings.findOne({})) ?? DEFAULTS
}

export const notifyIds = (s: ContactsSettings): string[] => s.risk_notify_user_ids.split(',').filter(Boolean)

export const toSettings = (s: ContactsSettings): ContactsSettingsDto => ({
  requirePhone: s.require_phone === 1,
  requireEmail: s.require_email === 1,
  duplicateByName: s.duplicate_by_name === 1,
  duplicateByPhone: s.duplicate_by_phone === 1,
  duplicateByEmail: s.duplicate_by_email === 1,
  defaultCreditLimit: s.default_credit_limit,
  defaultCreditCurrency: s.default_credit_currency,
  riskBehavior: s.risk_behavior === 'block' ? 'block' : 'warn',
  riskNotifyUserIds: notifyIds(s),
  duplicateOwnerUserId: s.duplicate_owner_user_id,
  version: s.version,
})

type SettingsInput = {
  version: number
  requirePhone: boolean
  requireEmail: boolean
  duplicateByName: boolean
  duplicateByPhone: boolean
  duplicateByEmail: boolean
  defaultCreditLimit?: string
  defaultCreditCurrency?: string
  riskBehavior: 'warn' | 'block'
  riskNotifyUserIds: readonly string[]
  duplicateOwnerUserId?: string
}

export function settingsQueryHandlers(deps: ContactsDeps) {
  const get: QueryHandlerRegistration<Record<string, never>, ContactsSettingsDto> = {
    query: GetContactsSettings,
    access: { permission: 'contacts.partner.read' },
    async handle() {
      return toSettings(await loadSettings(deps))
    },
  }
  return [get]
}

export function settingsCommandHandlers(deps: ContactsDeps) {
  const update: CommandHandlerRegistration<SettingsInput, ContactsSettingsDto> = {
    command: UpdateContactsSettings,
    access: { permission: 'contacts.settings.manage' },
    validate(input) {
      const r = new InputReader(input)
      const version = r.int('version', { required: true, min: 0 }) ?? 0
      const flag = (k: string) => r.bool(k) === true
      const limit = r.text('defaultCreditLimit', {
        pattern: /^\d{1,13}([.,]\d{1,4})?$/,
        patternMessage: __('tutar (150000,00)'),
      })
      const currency = r.text('defaultCreditCurrency', { pattern: /^[A-Z]{3}$/, patternMessage: __('para birimi kodu') })
      if (limit && !currency) r.issues.push({ path: 'defaultCreditCurrency', message: __('zorunlu') })
      const riskBehavior = r.text('riskBehavior') ?? 'warn'
      if (riskBehavior !== 'warn' && riskBehavior !== 'block')
        r.issues.push({ path: 'riskBehavior', message: __('geçersiz') })
      const riskNotifyUserIds = r.list('riskNotifyUserIds', { pattern: ID, max: 20 })
      const owner = r.text('duplicateOwnerUserId', { pattern: ID })
      const value: SettingsInput = {
        version,
        requirePhone: flag('requirePhone'),
        requireEmail: flag('requireEmail'),
        duplicateByName: flag('duplicateByName'),
        duplicateByPhone: flag('duplicateByPhone'),
        duplicateByEmail: flag('duplicateByEmail'),
        ...(limit ? { defaultCreditLimit: limit, defaultCreditCurrency: currency! } : {}),
        riskBehavior: riskBehavior as 'warn' | 'block',
        riskNotifyUserIds,
        ...(owner ? { duplicateOwnerUserId: owner } : {}),
      }
      r.done()
      return value
    },
    async handle(input, ctx: HandlerContext) {
      const issues: Array<{ path: string; message: string }> = []
      if (input.defaultCreditCurrency && !(await deps.refs.currency(input.defaultCreditCurrency)))
        issues.push({ path: 'defaultCreditCurrency', message: __('listede yok') })
      for (const id of [
        ...input.riskNotifyUserIds,
        ...(input.duplicateOwnerUserId ? [input.duplicateOwnerUserId] : []),
      ])
        if (!(await deps.refs.user(id))) issues.push({ path: 'riskNotifyUserIds', message: __('kullanıcı bulunamadı') })
      if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)

      const existing = await deps.t.settings.findOne({})
      const patch = {
        require_phone: input.requirePhone ? 1 : 0,
        require_email: input.requireEmail ? 1 : 0,
        duplicate_by_name: input.duplicateByName ? 1 : 0,
        duplicate_by_phone: input.duplicateByPhone ? 1 : 0,
        duplicate_by_email: input.duplicateByEmail ? 1 : 0,
        default_credit_limit: input.defaultCreditLimit
          ? Money.parse(input.defaultCreditLimit.replace(',', '.'), input.defaultCreditCurrency!).toDecimalString()
          : null,
        default_credit_currency: input.defaultCreditLimit ? input.defaultCreditCurrency! : null,
        risk_behavior: input.riskBehavior,
        risk_notify_user_ids: [...new Set(input.riskNotifyUserIds)].join(','),
        duplicate_owner_user_id: input.duplicateOwnerUserId ?? null,
        updated_at: ctx.now().toISOString(),
      }
      let version: number
      if (existing) {
        version = await deps.t.settings.updateVersioned({ id: existing.id }, input.version, patch)
      } else {
        if (input.version !== 0) throw new ValidationError(__('Ayarlar siz düzenlerken değişti; sayfayı yenileyin.'), [])
        version = 1
        await deps.t.settings.insert({ id: ctx.newId(), company_id: ctx.companyId!, ...patch, version })
      }
      ctx.audit.resource('contacts.settings', ctx.companyId!)
      return toSettings({ ...patch, version })
    },
  }
  return [update]
}
