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
  version: number
  updated_at: string
}

const MANAGE = { permission: 'crm.settings.manage' } as const
const RESOURCE = 'crm.settings'

/** Kaydedilmemiş şirkette geçerli olan değerler */
export const SETTINGS_DEFAULTS: CrmSettingsDto = {
  hotLeadScore: 50,
  version: 0,
}

/** Modülün iş kuralları ayarı buradan okur. */
export async function loadSettings(table: ScopedTable<SettingsRow>): Promise<CrmSettingsDto> {
  const row = await table.findOne({})
  if (!row) return SETTINGS_DEFAULTS
  return {
    hotLeadScore: row.hot_lead_score,
    version: row.version,
  }
}

type Input = Partial<{ [K in keyof CrmSettingsDto]: NonNullable<CrmSettingsDto[K]> }> & { version: number }

export function readSettingsInput(r: InputReader) {
  const hotLeadScore = r.int('hotLeadScore', { required: true, min: 1 })
  return {
    hotLeadScore: hotLeadScore as number,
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
        updated_at: ctx.now().toISOString(),
      }
      if (row) await table.updateVersioned({ id: row.id }, input.version, values)
      else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, ...values, version: 1 })
      ctx.audit.resource(RESOURCE, ctx.companyId!)
      return loadSettings(table)
    },
  }
}
