/** Destek ayarları: oku ve güncelle (üreten: atlas make:settings). İş kuralları bu dosyaya eklenir. */
import { ConflictError, __ } from '@atlas/kernel'
import {
  InputReader,
  type CommandHandlerRegistration,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  GetHelpdeskSettings,
  UpdateHelpdeskSettings,
  type HelpdeskSettingsDefaultPriority,
  type HelpdeskSettingsDto,
} from '../contracts/index.ts'

export type SettingsRow = {
  id: string
  company_id: string
  default_priority: string
  reopen_days: number
  auto_close_days: number
  notify_resolved: number
  send_survey: number
  version: number
  updated_at: string
}

const MANAGE = { permission: 'helpdesk.settings.manage' } as const
const RESOURCE = 'helpdesk.settings'

/** Kaydedilmemiş şirkette geçerli olan değerler */
export const SETTINGS_DEFAULTS: HelpdeskSettingsDto = {
  defaultPriority: 'normal',
  reopenDays: 7,
  autoCloseDays: 7,
  notifyResolved: true,
  sendSurvey: false,
  version: 0,
}

/** Modülün iş kuralları ayarı buradan okur. */
export async function loadSettings(table: ScopedTable<SettingsRow>): Promise<HelpdeskSettingsDto> {
  const row = await table.findOne({})
  if (!row) return SETTINGS_DEFAULTS
  return {
    defaultPriority: row.default_priority as HelpdeskSettingsDefaultPriority,
    reopenDays: row.reopen_days,
    autoCloseDays: row.auto_close_days,
    notifyResolved: row.notify_resolved === 1,
    sendSurvey: row.send_survey === 1,
    version: row.version,
  }
}

type Input = Partial<{ [K in keyof HelpdeskSettingsDto]: NonNullable<HelpdeskSettingsDto[K]> }> & { version: number }

export function readSettingsInput(r: InputReader) {
  const defaultPriority = r.text('defaultPriority', { required: true, pattern: /^(low|normal|high|urgent)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const reopenDays = r.int('reopenDays', { required: true, min: 0 })
  const autoCloseDays = r.int('autoCloseDays', { required: true, min: 0 })
  const notifyResolved = r.bool('notifyResolved') ?? true
  const sendSurvey = r.bool('sendSurvey') ?? false
  return {
    defaultPriority: defaultPriority as HelpdeskSettingsDefaultPriority,
    reopenDays: reopenDays as number,
    autoCloseDays: autoCloseDays as number,
    notifyResolved,
    sendSurvey,
  }
}

export const getSettings = (
  table: ScopedTable<SettingsRow>
): QueryHandlerRegistration<Record<string, never>, HelpdeskSettingsDto> => ({
  query: GetHelpdeskSettings,
  access: MANAGE,
  handle: () => loadSettings(table),
})

export function updateSettings(table: ScopedTable<SettingsRow>): CommandHandlerRegistration<Input, HelpdeskSettingsDto> {
  return {
    command: UpdateHelpdeskSettings,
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
        default_priority: input.defaultPriority,
        reopen_days: input.reopenDays,
        auto_close_days: input.autoCloseDays,
        notify_resolved: input.notifyResolved ? 1 : 0,
        send_survey: input.sendSurvey ? 1 : 0,
        updated_at: ctx.now().toISOString(),
      }
      if (row) await table.updateVersioned({ id: row.id }, input.version, values)
      else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, ...values, version: 1 })
      ctx.audit.resource(RESOURCE, ctx.companyId!)
      return loadSettings(table)
    },
  }
}
