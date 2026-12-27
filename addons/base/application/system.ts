/**
 * Kurulum: numara serileri, şirket ayarları, kurulu modüller ve denetim kaydı (Base, "Kurulum").
 * Numara sayaçları, modül kayıtları ve denetim kaydı Core'dadır; base bunlara yönetim portuyla erişir.
 */
import { ConflictError, ValidationError, __, translated } from '@atlas/kernel'
import type {
  AdministrationAccess,
  CommandHandlerRegistration,
  QueryHandlerRegistration,
  ScopedTable,
  SequenceReset,
} from '@atlas/sdk'
import {
  ChangeSequenceTemplate,
  GetCompanySettings,
  GetRestartStatus,
  ListModules,
  ListSequences,
  NextSequencePreview,
  RestartApplication,
  SearchAuditLog,
  SetModuleEnabled,
  UpdateCompanySettings,
  type AuditEntryDto,
  type AuditSearchInput,
  type ModuleInfoDto,
  type RestartStatusDto,
  type SequenceDto,
  type SettingDto,
} from '../contracts/index.ts'
import { SETTINGS, normalizeSetting, settingDefinition, type SettingDefinition } from '../domain/settings.ts'
import type { FinanceTables } from './ports/finance-store.ts'
import type { UserRow } from './ports/identity-store.ts'
import { InputReader } from './validate.ts'

export type SettingRow = { key: string; value: string; updated_at: string; updated_by: string | null }

export interface SystemDeps {
  /** Register sonrası çağrılır; yönetim portu kabiliyet denetiminden geçer. */
  readonly admin: () => AdministrationAccess
  readonly settings: ScopedTable<SettingRow>
  readonly users: ScopedTable<UserRow>
  readonly f: Pick<FinanceTables, 'paymentTerms' | 'incoterms'>
}

const SEQUENCE_MANAGE = { permission: 'base.sequence.manage' } as const
const SETTINGS_MANAGE = { permission: 'base.settings.manage' } as const
const MODULE_MANAGE = { permission: 'base.module.manage' } as const
const AUDIT_READ = { permission: 'base.audit.read' } as const
const RESETS: readonly SequenceReset[] = ['yearly', 'monthly', 'never']
const PAGE = 50
const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Base'in kendi numara serisi; onay talepleri (sıradaki adım) bu seriyi kullanır. */
export const APPROVAL_SEQUENCE = translated({
  code: 'base.approval-request',
  pattern: 'ONY-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Onay talebi',
} as const)

async function settingOptions(deps: SystemDeps, def: SettingDefinition, companyId: string) {
  if (def.source === 'payment-terms') {
    const rows = await deps.f.paymentTerms.find({ company_id: companyId, is_active: 1 }, { orderBy: [['name', 'asc']] })
    return rows.map((r) => ({ value: r.id, label: r.name }))
  }
  if (def.source === 'incoterms') {
    const rows = await deps.f.incoterms.find({ is_active: 1 }, { orderBy: [['sequence', 'asc']] })
    return rows.map((r) => ({ value: r.code, label: `${r.code} · ${r.name}` }))
  }
  return [...(def.options ?? [])]
}

async function readSettings(deps: SystemDeps, companyId: string): Promise<SettingDto[]> {
  const stored = new Map((await deps.settings.find()).map((r) => [r.key, r.value]))
  const out: SettingDto[] = []
  for (const def of SETTINGS) {
    const value = stored.get(def.key)
    out.push({
      key: def.key,
      group: def.group,
      label: def.label,
      hint: def.hint,
      type: def.type,
      value: value ?? def.defaultValue,
      defaultValue: def.defaultValue,
      isDefault: value === undefined,
      options: await settingOptions(deps, def, companyId),
      ...(def.min !== undefined ? { min: def.min } : {}),
      ...(def.max !== undefined ? { max: def.max } : {}),
    })
  }
  return out
}

function toSequenceDto(s: Awaited<ReturnType<AdministrationAccess['sequences']['list']>>[number]): SequenceDto {
  return {
    code: s.code,
    owner: s.owner,
    label: s.label ?? s.code,
    defaultPattern: s.defaultPattern,
    defaultReset: s.defaultReset,
    pattern: s.pattern,
    reset: s.reset,
    overridden: s.overridden,
    pending: s.pending ?? null,
    lastValue: s.lastValue,
    preview: s.preview,
  }
}

const text = (v: unknown): string =>
  v === null || v === undefined ? '' : typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v)

function changeList(changes: unknown): AuditEntryDto['changes'] {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) return []
  return Object.entries(changes as Record<string, unknown>)
    .filter(([, v]) => v && typeof v === 'object' && ('before' in (v as object) || 'after' in (v as object)))
    .map(([field, v]) => {
      const c = v as { before?: unknown; after?: unknown }
      return { field, before: text(c.before), after: text(c.after) }
    })
}

export function systemQueryHandlers(deps: SystemDeps) {
  const listSequences: QueryHandlerRegistration<Record<string, never>, SequenceDto[]> = {
    query: ListSequences,
    access: SEQUENCE_MANAGE,
    async handle(_input, ctx) {
      return (await deps.admin().sequences.list(ctx.companyId!)).map(toSequenceDto)
    },
  }

  const preview: QueryHandlerRegistration<{ documentType: string }, { preview: string }> = {
    query: NextSequencePreview,
    access: { public: true },
    validate(input) {
      const r = new InputReader(input)
      const documentType =
        r.text('documentType', { required: true, max: 100, pattern: /^[a-z][a-z0-9_-]*\.[a-z0-9._-]+$/ }) ?? ''
      r.done()
      return { documentType }
    },
    async handle(input, ctx) {
      return { preview: await ctx.sequences.preview(input.documentType) }
    },
  }

  const getSettings: QueryHandlerRegistration<Record<string, never>, SettingDto[]> = {
    query: GetCompanySettings,
    // Diğer modüller ayarları okur; ekran ayrıca base.settings.manage ister.
    access: { public: true },
    async handle(_input, ctx) {
      return readSettings(deps, ctx.companyId!)
    },
  }

  const listModules: QueryHandlerRegistration<Record<string, never>, ModuleInfoDto[]> = {
    query: ListModules,
    access: SETTINGS_MANAGE,
    requiresCompany: false,
    async handle() {
      return (await deps.admin().modules.list()).map((m) => ({
        id: m.id,
        name: m.name,
        version: m.version ?? '',
        trust: m.trust ?? '',
        state: m.state,
        installState: m.installState,
        installedAt: m.installedAt,
        failure: m.failure ?? null,
        dependencies: m.dependencies,
        nextState: m.nextState,
        locked: m.locked,
        opensWith: m.opensWith,
        closesWith: m.closesWith,
      }))
    },
  }

  const restartStatus: QueryHandlerRegistration<Record<string, never>, RestartStatusDto> = {
    query: GetRestartStatus,
    access: SETTINGS_MANAGE,
    requiresCompany: false,
    async handle() {
      const { startedAt, restart } = deps.admin().modules
      return { startedAt, available: restart !== undefined }
    },
  }

  const searchAudit: QueryHandlerRegistration<
    AuditSearchInput,
    { entries: AuditEntryDto[]; page: number; hasMore: boolean }
  > = {
    query: SearchAuditLog,
    access: AUDIT_READ,
    validate(input) {
      const r = new InputReader(input)
      const actorId = r.text('actorId', { max: 64 })
      const module = r.text('module', { max: 64, pattern: /^[a-z][a-z0-9_-]*$/ })
      const resourceType = r.text('resourceType', { max: 64 })
      const resourceId = r.text('resourceId', { max: 128 })
      const outcome = r.text('outcome', { pattern: /^(success|denied|failed)$/ })
      const from = r.text('from', { pattern: DATE, patternMessage: __('YYYY-AA-GG olmalı') })
      const to = r.text('to', { pattern: DATE, patternMessage: __('YYYY-AA-GG olmalı') })
      const page = r.int('page', { min: 1, max: 10_000 })
      r.done()
      return {
        ...(actorId ? { actorId } : {}),
        ...(module ? { module } : {}),
        ...(resourceType ? { resourceType } : {}),
        ...(resourceId ? { resourceId } : {}),
        ...(outcome ? { outcome: outcome as 'success' | 'denied' | 'failed' } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
        ...(page ? { page } : {}),
      }
    },
    async handle(input, ctx) {
      const page = input.page ?? 1
      const { entries, hasMore } = await deps.admin().audit.search({
        companyId: ctx.companyId!,
        ...(input.actorId ? { actorId: input.actorId } : {}),
        ...(input.module ? { action: `${input.module}.` } : {}),
        ...(input.resourceType ? { resourceType: input.resourceType } : {}),
        ...(input.resourceId ? { resourceId: input.resourceId } : {}),
        ...(input.outcome ? { outcome: input.outcome } : {}),
        ...(input.from ? { from: input.from } : {}),
        ...(input.to ? { to: input.to } : {}),
        limit: PAGE,
        offset: (page - 1) * PAGE,
      })
      const ids = [...new Set(entries.map((e) => e.actorId).filter((id): id is string => Boolean(id)))]
      const names = new Map<string, string>()
      for (const id of ids) {
        const user = await deps.users.findOne({ id })
        if (user) names.set(id, user.name)
      }
      return {
        page,
        hasMore,
        entries: entries.map((e) => ({
          seq: e.seq,
          occurredAt: e.occurredAt,
          actorId: e.actorId,
          actorName: e.actorId && e.actorId !== 'system' ? (names.get(e.actorId) ?? e.actorId) : __('Sistem'),
          authMethod: e.authMethod,
          action: e.action,
          module: e.action.split('.')[0] ?? '',
          resourceType: e.resourceType,
          resourceId: e.resourceId,
          outcome: e.outcome,
          reason: e.reason,
          ip: e.ip,
          changes: changeList(e.changes),
        })),
      }
    },
  }

  return [listSequences, preview, getSettings, listModules, restartStatus, searchAudit]
}

export function systemCommandHandlers(deps: SystemDeps) {
  const changeTemplate: CommandHandlerRegistration<
    { code: string; pattern: string; reset: SequenceReset },
    { appliesFrom: string | null }
  > = {
    command: ChangeSequenceTemplate,
    access: SEQUENCE_MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const code = r.text('code', { required: true, max: 100 }) ?? ''
      const pattern = r.text('pattern', { required: true, max: 64 }) ?? ''
      const reset = r.text('reset', { required: true }) ?? ''
      if (reset && !RESETS.includes(reset as SequenceReset)) r.issues.push({ path: 'reset', message: __('geçersiz dönem') })
      r.done()
      return { code, pattern, reset: reset as SequenceReset }
    },
    async handle(input, ctx) {
      const admin = deps.admin()
      const before = (await admin.sequences.list(ctx.companyId!)).find((s) => s.code === input.code)
      if (!before) throw new ValidationError(__('Numara serisi bulunamadı.'), [{ path: 'code', message: __('tanımlı değil') }])
      let result: { appliesFrom: string | null }
      try {
        result = await admin.sequences.setTemplate(ctx.companyId!, input.code, input.pattern, input.reset)
      } catch (error) {
        // Core şablon hatasını alan hatasına çevir (form doğru alanı işaretlesin).
        if (error instanceof ValidationError && error.issues.length === 0) {
          throw new ValidationError(error.message, [{ path: 'pattern', message: error.message }])
        }
        throw error
      }
      ctx.audit.resource('sequence', input.code, {
        pattern: { before: before.pattern, after: input.pattern },
        reset: { before: before.reset, after: input.reset },
        ...(result.appliesFrom ? { appliesFrom: { before: null, after: result.appliesFrom } } : {}),
      })
      return result
    },
  }

  const updateSettings: CommandHandlerRegistration<{ values: Record<string, string> }, SettingDto[]> = {
    command: UpdateCompanySettings,
    access: SETTINGS_MANAGE,
    validate(input) {
      const raw = input && typeof input === 'object' ? (input as { values?: unknown }).values : undefined
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new ValidationError(__('Ayar değerleri eksik.'), [{ path: 'values', message: __('zorunlu') }])
      }
      const values: Record<string, string> = {}
      const issues: { path: string; message: string }[] = []
      for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
        if (!settingDefinition(key)) issues.push({ path: key, message: __('bilinmeyen ayar') })
        else if (typeof value !== 'string') issues.push({ path: key, message: __('metin olmalı') })
        else values[key] = value
      }
      if (issues.length) throw new ValidationError(__('Lütfen işaretli alanları düzeltin.'), issues)
      return { values }
    },
    async handle(input, ctx) {
      const companyId = ctx.companyId!
      const stored = new Map((await deps.settings.find()).map((r) => [r.key, r.value]))
      const issues: { path: string; message: string }[] = []
      const changes: Record<string, { before: string; after: string }> = {}
      const now = ctx.now().toISOString()
      const updates: Array<{ key: string; value: string }> = []
      for (const [key, raw] of Object.entries(input.values)) {
        const def = settingDefinition(key)!
        const allowed =
          def.type === 'select' ? new Set((await settingOptions(deps, def, companyId)).map((o) => o.value)) : undefined
        const result = normalizeSetting(def, raw, allowed)
        if ('error' in result) {
          issues.push({ path: key, message: result.error })
          continue
        }
        const before = stored.get(key) ?? def.defaultValue
        if (before !== result.value) {
          changes[key] = { before, after: result.value }
          updates.push({ key, value: result.value })
        }
      }
      if (issues.length) throw new ValidationError(__('Lütfen işaretli alanları düzeltin.'), issues)
      for (const { key, value } of updates) {
        const patch = { value, updated_at: now, updated_by: ctx.principal?.id ?? null }
        if (stored.has(key)) await deps.settings.update({ key }, patch)
        else await deps.settings.insert({ key, ...patch })
      }
      if (updates.length) ctx.audit.resource('company-settings', companyId, changes)
      return readSettings(deps, companyId)
    },
  }

  const setModule: CommandHandlerRegistration<{ id: string; enabled: boolean }, { changed: readonly string[] }> = {
    command: SetModuleEnabled,
    access: MODULE_MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, max: 64, pattern: /^[a-z][a-z0-9_]*$/ }) ?? ''
      const enabled = r.bool('enabled')
      if (enabled === undefined) r.issues.push({ path: 'enabled', message: __('zorunlu') })
      r.done()
      return { id, enabled: enabled === true }
    },
    async handle(input, ctx) {
      const changed = await deps.admin().modules.setEnabled(input.id, input.enabled)
      ctx.audit.resource('module', input.id, { [input.enabled ? 'opened' : 'closed']: { after: changed } })
      return { changed }
    },
  }

  const restart: CommandHandlerRegistration<Record<string, never>, void> = {
    command: RestartApplication,
    access: MODULE_MANAGE,
    async handle(_input, ctx) {
      const { restart } = deps.admin().modules
      if (!restart) throw new ConflictError(__('Sunucu kendini yeniden başlatamıyor; elle yeniden başlatın.'))
      ctx.audit.resource('system', 'restart')
      ctx.afterCommit(() => restart())
    },
  }

  return [changeTemplate, updateSettings, setModule, restart]
}
