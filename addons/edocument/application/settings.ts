/** e-Belge ayarları ve entegratör seçimi (Modül Kitapçığı edocument, "Ayarlar"). */
import { ConflictError } from '@atlas/kernel'
import type { CommandHandlerRegistration, InputIssue, QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetEDocumentSettings,
  UpdateEDocumentSettings,
  type EDocumentSettingsDto,
} from '../contracts/index.ts'
import { partyIssues, type UblParty } from '../domain/ubl.ts'
import { DATE, SETTINGS_RESOURCE, failOn, validator, type EDocumentDeps } from './deps.ts'
import { RefreshTaxpayersJob } from './job-definitions.ts'
import type { SettingsRow } from './rows.ts'

const SETTINGS = { permission: 'edocument.settings.manage' } as const

export async function loadSettings(deps: EDocumentDeps): Promise<EDocumentSettingsDto> {
  const s = await deps.t.settings.findOne({})
  return {
    efaturaSince: s?.efatura_since ?? '',
    earsivSince: s?.earsiv_since ?? '',
    defaultProfile: s?.default_profile ?? 'TEMELFATURA',
    earsivDelivery: s?.earsiv_delivery ?? 'electronic',
    autoSend: s ? s.auto_send === 1 : true,
    taxpayerCacheHours: s?.taxpayer_cache_hours ?? 24,
    senderCity: s?.sender_city ?? '',
    senderDistrict: s?.sender_district ?? '',
    version: s?.version ?? 0,
  }
}

/** Gönderici: şirket kartı ile ayarlardaki il ve ilçe */
export async function senderParty(deps: EDocumentDeps, s: EDocumentSettingsDto): Promise<UblParty> {
  const c = await deps.refs.company()
  return {
    taxId: c.taxNumber,
    name: c.name,
    taxOffice: c.taxOffice,
    street: c.address.replace(/\s+/g, ' ').trim(),
    district: s.senderDistrict,
    city: s.senderCity,
    postalCode: '',
    country: { code: 'TR', name: 'Türkiye' },
    phone: c.phone,
    email: c.email,
    website: '',
    mersisNo: c.mersisNo,
  }
}
export const senderIssues = (p: UblParty) => [
  ...partyIssues('Şirket kartı', p),
  ...(p.taxOffice ? [] : ['Şirket kartı: vergi dairesi gerekli.']),
]

type SettingsInput = Partial<Omit<EDocumentSettingsDto, 'version'>> & { version: number }

export function settingsHandlers(deps: EDocumentDeps) {
  const get: QueryHandlerRegistration<Record<string, never>, EDocumentSettingsDto> = {
    query: GetEDocumentSettings,
    access: SETTINGS,
    handle: () => loadSettings(deps),
  }
  const update: CommandHandlerRegistration<SettingsInput, EDocumentSettingsDto> = {
    command: UpdateEDocumentSettings,
    access: SETTINGS,
    validate: validator((r) => {
      const out: Record<string, unknown> = { version: r.int('version', { required: true, min: 0 }) ?? 0 }
      const put = (key: string, value: unknown) => {
        if (value !== undefined) out[key] = value
      }
      const oneOf = (path: string, allowed: readonly string[]) => {
        const v = r.text(path)
        if (v !== undefined && !allowed.includes(v)) r.issues.push({ path, message: 'geçersiz seçim' })
        put(path, v)
      }
      for (const path of ['efaturaSince', 'earsivSince'])
        put(path, r.text(path, { pattern: DATE, patternMessage: 'YYYY-AA-GG' }))
      oneOf('defaultProfile', ['TEMELFATURA', 'TICARIFATURA'])
      oneOf('earsivDelivery', ['electronic', 'paper'])
      put('autoSend', r.bool('autoSend'))
      put('taxpayerCacheHours', r.int('taxpayerCacheHours', { min: 1, max: 720 }))
      put('senderCity', r.text('senderCity', { max: 60 }))
      put('senderDistrict', r.text('senderDistrict', { max: 60 }))
      return out as unknown as SettingsInput
    }),
    async handle(input, ctx) {
      const before = await loadSettings(deps)
      if (before.version !== input.version)
        throw new ConflictError('Ayarlar siz düzenlerken değişti; sayfayı yenileyin.')
      const after = { ...before, ...input }
      if (after.efaturaSince || after.earsivSince) {
        const issues: InputIssue[] = []
        if (!after.senderCity) issues.push({ path: 'senderCity', message: 'e-Belge için gerekli' })
        if (!after.senderDistrict) issues.push({ path: 'senderDistrict', message: 'e-Belge için gerekli' })
        failOn(issues)
        const missing = senderIssues(await senderParty(deps, after))
        if (missing.length) throw new ConflictError(`e-Belge açılamaz. ${missing.join(' ')}`)
      }
      const patch: Omit<SettingsRow, 'id' | 'company_id' | 'version'> = {
        efatura_since: after.efaturaSince,
        earsiv_since: after.earsivSince,
        default_profile: after.defaultProfile,
        earsiv_delivery: after.earsivDelivery,
        auto_send: after.autoSend ? 1 : 0,
        taxpayer_cache_hours: after.taxpayerCacheHours,
        sender_city: after.senderCity,
        sender_district: after.senderDistrict,
        updated_at: ctx.now().toISOString(),
      }
      const row = await deps.t.settings.findOne({})
      if (row) await deps.t.settings.updateVersioned({ id: row.id }, input.version, patch)
      else await deps.t.settings.insert({ id: ctx.newId(), company_id: ctx.companyId!, ...patch, version: 1 } as SettingsRow)
      // Fatura kesilmeye başlamadan carilerin mükellef durumu öğrenilir.
      if (after.efaturaSince && !before.efaturaSince)
        await ctx.jobs.enqueue(RefreshTaxpayersJob, undefined, { uniqueKey: 'enable' })
      const saved = await loadSettings(deps)
      const keys = Object.keys(saved).filter((k) => k !== 'version') as Array<Exclude<keyof EDocumentSettingsDto, 'version'>>
      ctx.audit.resource(
        SETTINGS_RESOURCE,
        ctx.companyId!,
        Object.fromEntries(keys.map((k) => [k, { before: before[k], after: saved[k] }]))
      )
      return saved
    },
  }
  return { queries: [get], commands: [update] }
}
