/** Proje ayarları: oku ve güncelle (üreten: atlas make:settings). İş kuralları bu dosyaya eklenir. */
import { ConflictError, __ } from '@atlas/kernel'
import {
  InputReader,
  type CommandHandlerRegistration,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  GetProjectSettings,
  UpdateProjectSettings,
  type ProjectSettingsTimeUnit,
  type ProjectSettingsLinkRule,
  type ProjectSettingsDto,
} from '../contracts/index.ts'

export type SettingsRow = {
  id: string
  company_id: string
  time_unit: string
  daily_limit: string
  require_approval: number
  budget_alert: number
  link_rule: string
  weekly_hours: number
  project_from_order: number
  version: number
  updated_at: string
}

const MANAGE = { permission: 'project.settings.manage' } as const
const RESOURCE = 'project.settings'
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/

/** Kaydedilmemiş şirkette geçerli olan değerler */
export const SETTINGS_DEFAULTS: ProjectSettingsDto = {
  timeUnit: '15',
  dailyLimit: '24',
  requireApproval: true,
  budgetAlert: 80,
  linkRule: 'block',
  weeklyHours: 45,
  projectFromOrder: false,
  version: 0,
}

/** Modülün iş kuralları ayarı buradan okur. */
export async function loadSettings(table: ScopedTable<SettingsRow>): Promise<ProjectSettingsDto> {
  const row = await table.findOne({})
  if (!row) return SETTINGS_DEFAULTS
  return {
    timeUnit: row.time_unit as ProjectSettingsTimeUnit,
    dailyLimit: row.daily_limit,
    requireApproval: row.require_approval === 1,
    budgetAlert: row.budget_alert,
    linkRule: row.link_rule as ProjectSettingsLinkRule,
    weeklyHours: row.weekly_hours,
    projectFromOrder: row.project_from_order === 1,
    version: row.version,
  }
}

type Input = Partial<{ [K in keyof ProjectSettingsDto]: NonNullable<ProjectSettingsDto[K]> }> & { version: number }

export function readSettingsInput(r: InputReader) {
  const timeUnit = r.text('timeUnit', { required: true, pattern: /^(15|30|60)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const dailyLimit = r.text('dailyLimit', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  const requireApproval = r.bool('requireApproval') ?? true
  if (dailyLimit && (Number(dailyLimit) <= 0 || Number(dailyLimit) > 24)) r.issues.push({ path: 'dailyLimit', message: __('0 ile 24 arasında olmalı') })
  const budgetAlert = r.int('budgetAlert', { required: true, min: 0, max: 100 })
  const linkRule = r.text('linkRule', { required: true, pattern: /^(block|warn)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const weeklyHours = r.int('weeklyHours', { required: true, min: 1, max: 168 })
  const projectFromOrder = r.bool('projectFromOrder') ?? false
  return {
    timeUnit: timeUnit as ProjectSettingsTimeUnit,
    dailyLimit: dailyLimit as string,
    requireApproval,
    budgetAlert: budgetAlert as number,
    linkRule: linkRule as ProjectSettingsLinkRule,
    weeklyHours: weeklyHours as number,
    projectFromOrder,
  }
}

export const getSettings = (
  table: ScopedTable<SettingsRow>
): QueryHandlerRegistration<Record<string, never>, ProjectSettingsDto> => ({
  query: GetProjectSettings,
  access: MANAGE,
  handle: () => loadSettings(table),
})

export function updateSettings(table: ScopedTable<SettingsRow>): CommandHandlerRegistration<Input, ProjectSettingsDto> {
  return {
    command: UpdateProjectSettings,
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
        time_unit: input.timeUnit,
        daily_limit: input.dailyLimit,
        require_approval: input.requireApproval ? 1 : 0,
        budget_alert: input.budgetAlert,
        link_rule: input.linkRule,
        weekly_hours: input.weeklyHours,
        project_from_order: input.projectFromOrder ? 1 : 0,
        updated_at: ctx.now().toISOString(),
      }
      if (row) await table.updateVersioned({ id: row.id }, input.version, values)
      else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, ...values, version: 1 })
      ctx.audit.resource(RESOURCE, ctx.companyId!)
      return loadSettings(table)
    },
  }
}
