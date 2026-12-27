/** Sabit kıymet ayarları: oku ve güncelle (üreten: atlas make:settings). İş kuralları bu dosyaya eklenir. */
import { ConflictError, __ } from '@atlas/kernel'
import {
  InputReader,
  type CommandHandlerRegistration,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  GetAssetsSettings,
  UpdateAssetsSettings,
  type AssetsSettingsDto,
} from '../contracts/index.ts'

export type SettingsRow = {
  id: string
  company_id: string
  declining_max_rate: string
  direct_expense_limit: string
  prorata_all: number
  version: number
  updated_at: string
}

const MANAGE = { permission: 'assets.settings.manage' } as const
const RESOURCE = 'assets.settings'
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/

/** Kaydedilmemiş şirkette geçerli olan değerler */
export const SETTINGS_DEFAULTS: AssetsSettingsDto = {
  decliningMaxRate: '50',
  directExpenseLimit: '12000',
  prorataAll: false,
  version: 0,
}

/** Modülün iş kuralları ayarı buradan okur. */
export async function loadSettings(table: ScopedTable<SettingsRow>): Promise<AssetsSettingsDto> {
  const row = await table.findOne({})
  if (!row) return SETTINGS_DEFAULTS
  return {
    decliningMaxRate: row.declining_max_rate,
    directExpenseLimit: row.direct_expense_limit,
    prorataAll: row.prorata_all === 1,
    version: row.version,
  }
}

type Input = Partial<{ [K in keyof AssetsSettingsDto]: NonNullable<AssetsSettingsDto[K]> }> & { version: number }

export function readSettingsInput(r: InputReader) {
  const decliningMaxRate = r.text('decliningMaxRate', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  const directExpenseLimit = r.text('directExpenseLimit', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  if (decliningMaxRate && !/^(100(\.0+)?|[1-9]\d?(\.\d{1,2})?)$/.test(decliningMaxRate))
    r.issues.push({ path: 'decliningMaxRate', message: __('1 ile 100 arasında, en çok 2 ondalıklı yüzde') })
  if (directExpenseLimit?.startsWith('-')) r.issues.push({ path: 'directExpenseLimit', message: __('eksi olamaz') })
  const prorataAll = r.bool('prorataAll') ?? false
  return {
    decliningMaxRate: decliningMaxRate as string,
    directExpenseLimit: directExpenseLimit as string,
    prorataAll,
  }
}

export const getSettings = (
  table: ScopedTable<SettingsRow>
): QueryHandlerRegistration<Record<string, never>, AssetsSettingsDto> => ({
  query: GetAssetsSettings,
  access: MANAGE,
  handle: () => loadSettings(table),
})

export function updateSettings(table: ScopedTable<SettingsRow>): CommandHandlerRegistration<Input, AssetsSettingsDto> {
  return {
    command: UpdateAssetsSettings,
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
        declining_max_rate: input.decliningMaxRate,
        direct_expense_limit: input.directExpenseLimit,
        prorata_all: input.prorataAll ? 1 : 0,
        updated_at: ctx.now().toISOString(),
      }
      if (row) await table.updateVersioned({ id: row.id }, input.version, values)
      else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, ...values, version: 1 })
      ctx.audit.resource(RESOURCE, ctx.companyId!)
      return loadSettings(table)
    },
  }
}
