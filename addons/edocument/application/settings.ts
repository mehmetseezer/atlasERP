/** e-Belge ayarları ve entegratör seçimi (Modül Kitapçığı edocument, "Ayarlar"). */
import { ConflictError } from '@atlas/kernel'
import type { CommandHandlerRegistration, InputIssue, QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetEDocumentSettings,
  GetProviderSettings,
  UpdateEDocumentSettings,
  UpdateProviderSettings,
  type EDocumentSettingsDto,
  type ProviderSettingsDto,
} from '../contracts/index.ts'
import { partyIssues, type UblParty } from '../domain/ubl.ts'
import { DATE, PROVIDER_RESOURCE, SETTINGS_RESOURCE, failOn, validator, type EDocumentDeps } from './deps.ts'
import { RefreshTaxpayersJob } from './job-definitions.ts'
import type { EDocumentProvider, ProviderContext } from './ports/provider.ts'
import type { SettingsRow } from './rows.ts'

const SETTINGS = { permission: 'edocument.settings.manage' } as const
const PROVIDER = { permission: 'edocument.provider.manage' } as const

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

/** Etkin entegratör; kayıt yoksa test entegratörü */
export async function activeProvider(
  deps: EDocumentDeps
): Promise<{ provider: EDocumentProvider; context: Omit<ProviderContext, 'credentials'>; credentialsRef: string }> {
  const row = await deps.t.providers.findOne({ is_active: 1 })
  const provider = deps.providers.find((p) => p.code === (row?.provider_code ?? 'test'))
  if (!provider) throw new ConflictError(`"${row?.provider_code}" entegratörü bu kurulumda yok; Kurulum · Entegratör ekranından seçin.`)
  return {
    provider,
    context: { environment: row?.environment ?? 'test', senderAlias: row?.sender_alias ?? '' },
    credentialsRef: row?.credentials_ref ?? '',
  }
}

type SettingsInput = Partial<Omit<EDocumentSettingsDto, 'version'>> & { version: number }
type ProviderInput = { providerCode: string; environment: 'test' | 'live'; senderAlias?: string; version: number }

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

  const providerDto = async (): Promise<ProviderSettingsDto> => {
    const row = await deps.t.providers.findOne({ is_active: 1 })
    return {
      providerCode: row?.provider_code ?? 'test',
      environment: row?.environment ?? 'test',
      senderAlias: row?.sender_alias ?? '',
      version: row?.version ?? 0,
      available: deps.providers.map(({ code, name, description }) => ({ code, name, description })),
    }
  }
  const getProvider: QueryHandlerRegistration<Record<string, never>, ProviderSettingsDto> = {
    query: GetProviderSettings,
    access: PROVIDER,
    handle: providerDto,
  }
  const updateProvider: CommandHandlerRegistration<ProviderInput, ProviderSettingsDto> = {
    command: UpdateProviderSettings,
    access: PROVIDER,
    validate: validator((r) => {
      const environment = r.text('environment', { required: true }) ?? ''
      if (environment && environment !== 'test' && environment !== 'live')
        r.issues.push({ path: 'environment', message: 'geçersiz ortam' })
      const senderAlias = r.text('senderAlias', { max: 200 })
      return {
        providerCode: r.text('providerCode', { required: true, max: 40 }) ?? '',
        environment: environment as 'test' | 'live',
        version: r.int('version', { required: true, min: 0 }) ?? 0,
        ...(senderAlias === undefined ? {} : { senderAlias }),
      }
    }),
    async handle(input, ctx) {
      const before = await providerDto()
      if (before.version !== input.version)
        throw new ConflictError('Entegratör ayarı siz düzenlerken değişti; sayfayı yenileyin.')
      const provider = deps.providers.find((p) => p.code === input.providerCode)
      if (!provider) failOn([{ path: 'providerCode', message: 'entegratör bulunamadı' }])
      if (input.environment === 'live' && !provider!.supportsLive)
        failOn([{ path: 'environment', message: 'bu entegratör yalnızca test ortamında çalışır' }])
      // Gönderilmiş belgenin durumu ve iptali yalnızca onu gönderen entegratörden sorulabilir.
      if (input.providerCode !== before.providerCode && (await deps.t.documents.count({ status: 'sending' })))
        throw new ConflictError('Gönderilmekte olan belge var; birkaç dakika sonra yeniden deneyin.')
      const patch = {
        provider_code: input.providerCode,
        environment: input.environment,
        credentials_ref: `edocument.${input.providerCode}`,
        sender_alias: input.senderAlias ?? before.senderAlias,
        updated_at: ctx.now().toISOString(),
      }
      const row = await deps.t.providers.findOne({ is_active: 1 })
      if (row) await deps.t.providers.updateVersioned({ id: row.id }, input.version, patch)
      else
        await deps.t.providers.insert({ id: ctx.newId(), company_id: ctx.companyId!, ...patch, is_active: 1, version: 1 })
      const after = await providerDto()
      ctx.audit.resource(PROVIDER_RESOURCE, ctx.companyId!, {
        providerCode: { before: before.providerCode, after: after.providerCode },
        environment: { before: before.environment, after: after.environment },
        senderAlias: { before: before.senderAlias, after: after.senderAlias },
      })
      return after
    },
  }
  return { queries: [get, getProvider], commands: [update, updateProvider] }
}
