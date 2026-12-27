/** Kalite ayarları: oku ve güncelle (üreten: atlas make:settings). İş kuralları bu dosyaya eklenir. */
import { ConflictError, __ } from '@atlas/kernel'
import {
  InputReader,
  type CommandHandlerRegistration,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  GetQualitySettings,
  UpdateQualitySettings,
  type QualitySettingsDefaultSampling,
  type QualitySettingsDto,
} from '../contracts/index.ts'

export type SettingsRow = {
  id: string
  company_id: string
  critical_rejects_all: number
  default_sampling: string
  block_shipment: number
  verify_days: number
  version: number
  updated_at: string
}

const MANAGE = { permission: 'quality.settings.manage' } as const
const RESOURCE = 'quality.settings'

/** Kaydedilmemiş şirkette geçerli olan değerler */
export const SETTINGS_DEFAULTS: QualitySettingsDto = {
  criticalRejectsAll: true,
  defaultSampling: 'fixed',
  blockShipment: true,
  verifyDays: 30,
  version: 0,
}

/** Modülün iş kuralları ayarı buradan okur. */
export async function loadSettings(table: ScopedTable<SettingsRow>): Promise<QualitySettingsDto> {
  const row = await table.findOne({})
  if (!row) return SETTINGS_DEFAULTS
  return {
    criticalRejectsAll: row.critical_rejects_all === 1,
    defaultSampling: row.default_sampling as QualitySettingsDefaultSampling,
    blockShipment: row.block_shipment === 1,
    verifyDays: row.verify_days,
    version: row.version,
  }
}

type Input = Partial<{ [K in keyof QualitySettingsDto]: NonNullable<QualitySettingsDto[K]> }> & { version: number }

export function readSettingsInput(r: InputReader) {
  const criticalRejectsAll = r.bool('criticalRejectsAll') ?? true
  const defaultSampling = r.text('defaultSampling', { required: true, pattern: /^(all|fixed|percent|aql)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const blockShipment = r.bool('blockShipment') ?? true
  const verifyDays = r.int('verifyDays', { required: true, min: 0, max: 730 })
  return {
    criticalRejectsAll,
    defaultSampling: defaultSampling as QualitySettingsDefaultSampling,
    blockShipment,
    verifyDays: verifyDays as number,
  }
}

export const getSettings = (
  table: ScopedTable<SettingsRow>
): QueryHandlerRegistration<Record<string, never>, QualitySettingsDto> => ({
  query: GetQualitySettings,
  access: MANAGE,
  handle: () => loadSettings(table),
})

export function updateSettings(table: ScopedTable<SettingsRow>): CommandHandlerRegistration<Input, QualitySettingsDto> {
  return {
    command: UpdateQualitySettings,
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
        critical_rejects_all: input.criticalRejectsAll ? 1 : 0,
        default_sampling: input.defaultSampling,
        block_shipment: input.blockShipment ? 1 : 0,
        verify_days: input.verifyDays,
        updated_at: ctx.now().toISOString(),
      }
      if (row) await table.updateVersioned({ id: row.id }, input.version, values)
      else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, ...values, version: 1 })
      ctx.audit.resource(RESOURCE, ctx.companyId!)
      return loadSettings(table)
    },
  }
}
