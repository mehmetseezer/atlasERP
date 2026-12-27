/**
 * Entegratör bağlantıları: kurulu entegratörler, ortam başına ayarları ve etkin olanın seçimi. Şifreler gizli
 * değer kasasındadır (iş kuralı 14); bağlantı sınaması ağ çağrısı olduğu için arka plan işinde yapılır.
 */
import { ConflictError, __, sourceText } from '@atlas/kernel'
import {
  defineCommand,
  defineQuery,
  type CommandHandlerRegistration,
  type InputIssue,
  type InputReader,
  type QueryHandlerRegistration,
  type SecretAccess,
} from '@atlas/sdk'
import {
  EDocumentIntegrators,
  GetProviderSettings,
  ProviderError,
  TestProviderConnection,
  UpdateProviderSettings,
  type EDocumentProvider,
  type ProviderConnectionDto,
  type ProviderContext,
  type ProviderEnvironment,
  type ProviderField,
  type ProviderSettingsDto,
} from '../contracts/index.ts'
import { PROVIDER_RESOURCE, RECORD, failOn, validator, type Ctx, type EDocumentDeps } from './deps.ts'
import { RefreshTaxpayersJob, TestConnectionJob } from './job-definitions.ts'
import type { ProviderRow } from './rows.ts'

const MANAGE = { permission: 'edocument.provider.manage' } as const
const KEY = /^[a-z][a-z0-9-]{0,29}$/

export interface ProviderKey {
  readonly providerCode: string
  readonly environment: ProviderEnvironment
}
type ProviderInput = ProviderKey & {
  senderAlias?: string
  settings?: Readonly<Record<string, string>>
  activate?: boolean
  version: number
}

/** Bağlantının sır dışındaki kısmı; şifreleri iş kendi kasasından okur. */
export interface Connection extends ProviderKey {
  /** Entegratörün modülü kaldırıldıysa undefined */
  readonly provider: EDocumentProvider | undefined
  readonly senderAlias: string
  readonly settings: Readonly<Record<string, string>>
}
/** Girdi verilmezse etkin entegratör */
export const GetConnection = defineQuery<Partial<ProviderKey>, Connection>('edocument.get-connection.v1')
export const RecordConnectionTest = defineCommand<ProviderKey & { error: string }, void>(
  'edocument.record-connection-test.v1'
)

export async function integrators(ctx: Pick<Ctx, 'extensions'>): Promise<EDocumentProvider[]> {
  const all = (await ctx.extensions.collect(EDocumentIntegrators, {})).flat()
  const seen = new Set<string>()
  for (const p of all) {
    if (!KEY.test(p.code) || p.fields.some((f) => !KEY.test(f.key)))
      throw new Error(`Entegratör kodu ve alan adları küçük harf, rakam ve tireden oluşmalı: "${p.code}"`)
    if (seen.has(p.code)) throw new Error(`"${p.code}" entegratörünü birden çok modül ekliyor.`)
    seen.add(p.code)
  }
  return all
}

export async function activeProvider(deps: EDocumentDeps): Promise<ProviderKey> {
  const row = await deps.t.providers.findOne({ is_active: 1 })
  return row
    ? { providerCode: row.provider_code, environment: row.environment }
    : { providerCode: 'test', environment: 'test' }
}

const secretsOf = (k: ProviderKey) => `edocument.${k.providerCode}.${k.environment}`
const secretName = (k: ProviderKey, field: string) => `${secretsOf(k)}.${field}`

/** Adaptöre verilecek bağlam: kayıtlı ayarlar ve kasadaki şifreler. */
export async function providerContext(c: Connection, secrets: SecretAccess): Promise<ProviderContext> {
  const settings: Record<string, string> = {}
  for (const f of c.provider?.fields ?? [])
    settings[f.key] =
      (f.type === 'password' ? await secrets.get(secretName(c, f.key)) : c.settings[f.key]) ?? ''
  return { environment: c.environment, senderAlias: c.senderAlias, settings }
}

/** Tanınmayan hata geçici sayılır: belge kaybolmaz, 10 denemeden sonra kullanıcıya düşer. */
export const providerFailure = (error: unknown): { transient: boolean; code: string; message: string } =>
  error instanceof ProviderError
    ? { transient: error.transient, code: error.code, message: error.message }
    : {
        transient: true,
        code: '',
        message: __('Entegratöre ulaşılamadı: {error}', { error: error instanceof Error ? error.message : String(error) }),
      }

const parseSettings = (row: ProviderRow | undefined) =>
  JSON.parse(row?.settings ?? '{}') as Record<string, string>

function fieldIssue(f: ProviderField, value: string, environment: ProviderEnvironment): string | undefined {
  if (!value) return f.required ? 'zorunlu' : undefined
  if (f.type === 'select' && !f.options?.some((o) => o.value === value)) return __('geçersiz seçim')
  if (f.type !== 'url') return undefined
  if (!URL.canParse(value)) return __('geçerli bir adres değil')
  const { protocol } = new URL(value)
  if (protocol === 'https:' || (protocol === 'http:' && environment === 'test')) return undefined
  return __('https:// ile başlamalı')
}

const readKey = (r: InputReader): ProviderKey => {
  const environment = r.text('environment', { required: true }) ?? ''
  if (environment && environment !== 'test' && environment !== 'live')
    r.issues.push({ path: 'environment', message: __('geçersiz ortam') })
  return {
    providerCode: r.text('providerCode', { required: true, max: 40 }) ?? '',
    environment: environment as ProviderEnvironment,
  }
}
function readSettings(input: unknown, issues: InputIssue[]): Record<string, string> {
  const raw = (input as { settings?: unknown } | null)?.settings ?? {}
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    issues.push({ path: 'settings', message: __('alan adı ve değerlerden oluşmalı') })
    return {}
  }
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>))
    if (typeof value !== 'string' || value.length > 2000)
      issues.push({ path: `settings.${key}`, message: __('en çok 2000 karakterlik metin olmalı') })
    else out[key] = value
  return out
}

export function providerHandlers(deps: EDocumentDeps) {
  const rowOf = (k: ProviderKey) =>
    deps.t.providers.findOne({ provider_code: k.providerCode, environment: k.environment })

  async function toDto(ctx: Ctx, p: EDocumentProvider, k: ProviderKey, isActive: boolean): Promise<ProviderConnectionDto> {
    const row = await rowOf(k)
    const saved = parseSettings(row)
    const fields = await Promise.all(
      p.fields.map(async (f) => {
        const secret = f.type === 'password'
        return {
          key: f.key,
          label: f.label,
          type: f.type,
          required: f.required ?? false,
          hint: f.hint ?? '',
          options: f.options ?? [],
          value: secret ? '' : (saved[f.key] ?? f.defaults?.[k.environment] ?? ''),
          isSet: secret ? (await ctx.secrets.get(secretName(k, f.key))) !== undefined : !!saved[f.key],
        }
      })
    )
    return {
      ...k,
      name: p.name,
      description: p.description,
      isActive,
      senderAlias: row?.sender_alias ?? '',
      fields,
      test: { status: row?.test_status ?? '', message: row?.test_message ?? '', at: row?.tested_at ?? '' },
      version: row?.version ?? 0,
    }
  }
  async function settingsDto(ctx: Ctx): Promise<ProviderSettingsDto> {
    const active = await activeProvider(deps)
    const isActive = (k: ProviderKey) =>
      k.providerCode === active.providerCode && k.environment === active.environment
    const connections: ProviderConnectionDto[] = []
    for (const p of await integrators(ctx))
      for (const environment of p.environments) {
        const k = { providerCode: p.code, environment }
        connections.push(await toDto(ctx, p, k, isActive(k)))
      }
    return { active, connections }
  }
  async function find(ctx: Ctx, k: ProviderKey): Promise<EDocumentProvider> {
    const provider = (await integrators(ctx)).find((p) => p.code === k.providerCode)
    if (!provider) failOn([{ path: 'providerCode', message: __('entegratör bu kurulumda yok') }])
    if (!provider!.environments.includes(k.environment))
      failOn([{ path: 'environment', message: __('entegratör bu ortamda çalışmıyor') }])
    return provider!
  }

  const get: QueryHandlerRegistration<Record<string, never>, ProviderSettingsDto> = {
    query: GetProviderSettings,
    access: MANAGE,
    handle: (_input, ctx) => settingsDto(ctx),
  }
  const connection: QueryHandlerRegistration<Partial<ProviderKey>, Connection> = {
    query: GetConnection,
    access: RECORD,
    async handle({ providerCode, environment }, ctx) {
      const k = providerCode && environment ? { providerCode, environment } : await activeProvider(deps)
      const row = await rowOf(k)
      return {
        ...k,
        provider: (await integrators(ctx)).find((p) => p.code === k.providerCode),
        senderAlias: row?.sender_alias ?? '',
        settings: parseSettings(row),
      }
    },
  }

  const update: CommandHandlerRegistration<ProviderInput, ProviderSettingsDto> = {
    command: UpdateProviderSettings,
    access: MANAGE,
    validate: validator((r, input) => {
      const senderAlias = r.text('senderAlias', { max: 200 })
      return {
        ...readKey(r),
        ...(senderAlias === undefined ? {} : { senderAlias }),
        settings: readSettings(input, r.issues),
        activate: r.bool('activate') ?? false,
        version: r.int('version', { required: true, min: 0 }) ?? 0,
      }
    }),
    async handle(input, ctx) {
      const provider = await find(ctx, input)
      const row = await rowOf(input)
      if ((row?.version ?? 0) !== input.version)
        throw new ConflictError(__('Entegratör ayarı siz düzenlerken değişti; sayfayı yenileyin.'))

      const before = parseSettings(row)
      const settings: Record<string, string> = {}
      const newSecrets: Array<[key: string, value: string]> = []
      const issues: InputIssue[] = []
      for (const f of provider.fields) {
        const given = input.settings?.[f.key]
        const path = `settings.${f.key}`
        if (f.type === 'password') {
          // Boş bırakılan şifre değişmez; ekran kayıtlı şifreyi göstermez.
          if (given) newSecrets.push([f.key, given])
          else if (f.required && (await ctx.secrets.get(secretName(input, f.key))) === undefined)
            issues.push({ path, message: __('zorunlu') })
          continue
        }
        const value = (given ?? before[f.key] ?? f.defaults?.[input.environment] ?? '').trim()
        const issue = fieldIssue(f, value, input.environment)
        if (issue) issues.push({ path, message: issue })
        settings[f.key] = value
      }
      failOn(issues)

      for (const [key, value] of newSecrets) await ctx.secrets.set(secretName(input, key), value)
      const previous = await activeProvider(deps)
      const isActive = input.activate === true || row?.is_active === 1
      // Diğerlerinin ayarı kalır; geri dönülünce yeniden girilmez ve eski belgelerin durumu sorulabilir.
      if (isActive) await deps.t.providers.update({ is_active: 1 }, { is_active: 0 })
      const patch = {
        settings: JSON.stringify(settings),
        credentials_ref: provider.fields.some((f) => f.type === 'password') ? secretsOf(input) : '',
        sender_alias: input.senderAlias ?? row?.sender_alias ?? '',
        is_active: isActive ? 1 : 0,
        test_status: '' as const,
        test_message: '',
        tested_at: '',
        updated_at: ctx.now().toISOString(),
      }
      if (row) await deps.t.providers.updateVersioned({ id: row.id }, input.version, patch)
      else
        await deps.t.providers.insert({
          id: ctx.newId(),
          company_id: ctx.companyId!,
          provider_code: input.providerCode,
          environment: input.environment,
          ...patch,
          version: 1,
        })

      if (isActive && (previous.providerCode !== input.providerCode || previous.environment !== input.environment)) {
        // Önceki entegratörün (ör. test) mükellef bilgisi geçersizdir; belge türü yanlış seçilmesin diye yeniden sorulur.
        await deps.t.taxpayers.update({}, { checked_at: '', eirsaliye_checked_at: '' })
        await ctx.jobs.enqueue(RefreshTaxpayersJob, undefined)
      }

      const label = (k: ProviderKey) => `${k.providerCode}/${k.environment}`
      ctx.audit.resource(PROVIDER_RESOURCE, `${ctx.companyId!}:${label(input)}`, {
        active: { before: label(previous), after: label(isActive ? input : previous) },
        senderAlias: { before: row?.sender_alias ?? '', after: patch.sender_alias },
        ...Object.fromEntries(Object.keys(settings).map((k) => [k, { before: before[k] ?? '', after: settings[k] }])),
        // Şifrenin değeri değil, yalnızca değiştiği yazılır.
        ...Object.fromEntries(newSecrets.map(([k]) => [k, { after: sourceText('değiştirildi') }])),
      })
      return settingsDto(ctx)
    },
  }

  const test: CommandHandlerRegistration<ProviderKey, void> = {
    command: TestProviderConnection,
    access: MANAGE,
    validate: validator(readKey),
    async handle(k, ctx) {
      await find(ctx, k)
      const row = await rowOf(k)
      if (!row) throw new ConflictError(__('Önce entegratör ayarını kaydedin.'))
      await deps.t.providers.update({ id: row.id }, { test_status: 'running', test_message: '', tested_at: '' })
      await ctx.jobs.enqueue(TestConnectionJob, { ...k })
    },
  }
  const recordTest: CommandHandlerRegistration<ProviderKey & { error: string }, void> = {
    command: RecordConnectionTest,
    access: RECORD,
    async handle({ error, ...k }, ctx) {
      const row = await rowOf(k)
      // Sınama sürerken ayar değiştiyse sonuç eski ayara aittir.
      if (row?.test_status !== 'running') return
      await deps.t.providers.update(
        { id: row.id },
        { test_status: error ? 'failed' : 'ok', test_message: error.slice(0, 500), tested_at: ctx.now().toISOString() }
      )
    },
  }
  return { queries: [get, connection], commands: [update, test, recordTest] }
}
