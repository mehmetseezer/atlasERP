/** CRM ayarları: oku ve güncelle (üreten: atlas make:settings). İş kuralları bu dosyaya eklenir. */
import { ConflictError, __ } from '@atlas/kernel'
import {
  InputReader,
  type CommandHandlerRegistration,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  GetCrmSettings,
  UpdateCrmSettings,
  type CrmSettingsDto,
} from '../contracts/index.ts'

export type SettingsRow = {
  id: string
  company_id: string
  hot_lead_score: number
  silent_days: number
  lead_response_days: number
  next_step_rule: number
  version: number
  updated_at: string
}

const MANAGE = { permission: 'crm.settings.manage' } as const
const RESOURCE = 'crm.settings'

/** Kaydedilmemiş şirkette geçerli olan değerler */
export const SETTINGS_DEFAULTS: CrmSettingsDto = {
  hotLeadScore: 50,
  silentDays: 14,
  leadResponseDays: 1,
  nextStepRule: true,
  version: 0,
}

/** Modülün iş kuralları ayarı buradan okur. */
export async function loadSettings(table: ScopedTable<SettingsRow>): Promise<CrmSettingsDto> {
  const row = await table.findOne({})
  if (!row) return SETTINGS_DEFAULTS
  return {
    hotLeadScore: row.hot_lead_score,
    silentDays: row.silent_days,
    leadResponseDays: row.lead_response_days,
    nextStepRule: row.next_step_rule === 1,
    version: row.version,
  }
}

type Input = Partial<{ [K in keyof CrmSettingsDto]: NonNullable<CrmSettingsDto[K]> }> & { version: number }

export function readSettingsInput(r: InputReader) {
  const hotLeadScore = r.int('hotLeadScore', { required: true, min: 1 })
  const silentDays = r.int('silentDays', { required: true, min: 1 })
  const leadResponseDays = r.int('leadResponseDays', { required: true, min: 1 })
  const nextStepRule = r.bool('nextStepRule') ?? true
  return {
    hotLeadScore: hotLeadScore as number,
    silentDays: silentDays as number,
    leadResponseDays: leadResponseDays as number,
    nextStepRule,
  }
}

export const getSettings = (
  table: ScopedTable<SettingsRow>
): QueryHandlerRegistration<Record<string, never>, CrmSettingsDto> => ({
  query: GetCrmSettings,
  access: MANAGE,
  handle: () => loadSettings(table),
})

export function updateSettings(table: ScopedTable<SettingsRow>): CommandHandlerRegistration<Input, CrmSettingsDto> {
  return {
    command: UpdateCrmSettings,
    access: MANAGE,
    validate(raw) {
      const r = new InputReader(raw)
      const version = r.int('version', { required: true, min: 0 }) ?? 0
      const value = readSettingsInput(r)
      r.done()
      return { ...value, version }
    },
    async handle(raw, ctx) {
      const input = raw as ReturnType<typeof readSettingsInput> & { version: number }
      const row = await table.findOne({})
      if ((row?.version ?? 0) !== input.version)
        throw new ConflictError(__('Ayarlar siz düzenlerken değişti; sayfayı yenileyin.'))
      const values = {
        hot_lead_score: input.hotLeadScore,
        silent_days: input.silentDays,
        lead_response_days: input.leadResponseDays,
        next_step_rule: input.nextStepRule ? 1 : 0,
        updated_at: ctx.now().toISOString(),
      }
      if (row) await table.updateVersioned({ id: row.id }, input.version, values)
      else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, ...values, version: 1 })
      ctx.audit.resource(RESOURCE, ctx.companyId!)
      return loadSettings(table)
    },
  }
}
