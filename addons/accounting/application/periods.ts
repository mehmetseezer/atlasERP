/** Mali yıl, aylık dönemler ve dönem kilidi (iş kuralı 7 ve 11, "Durum makinesi"). */
import { ConflictError, DomainError, NotFoundError, __, sourceText } from '@atlas/kernel'
import type { CommandHandlerRegistration, InputReader, QueryHandlerRegistration } from '@atlas/sdk'
import {
  ChangeCostSet,
  GetFiscalYear,
  IsPeriodOpen,
  ListFiscalYears,
  LockPeriod,
  OpenFiscalYear,
  PeriodLockedV1,
  PeriodReopenedV1,
  ReopenPeriod,
  type FiscalYearDto,
  type PeriodCheckDto,
} from '../contracts/index.ts'
import type { CostSet } from '../domain/chart.ts'
import { monthsOf, periodName, storedPeriodName, periodStart } from '../domain/periods.ts'
import { loadChart } from './accounts.ts'
import { renumberJournal } from './book.ts'
import { loadDefaultRules } from './mapping.ts'
import {
  DATE,
  FISCAL_YEAR_RESOURCE,
  PERIOD_RESOURCE,
  failOn,
  readId,
  readRef,
  validator,
  type AccountingDeps,
  type Ctx,
  type Ref,
} from './deps.ts'
import type { FiscalYearRow, PeriodRow } from './rows.ts'

/** Dönem kontrolünü soran modüller; stok ve diğerleri kendi noktalarını açtığında eklenir. */
const LOCKABLE = ['finance'] as const
const modulesOf = (p: PeriodRow) => (p.locked_modules ? p.locked_modules.split(',') : [])

export const findPeriod = (deps: AccountingDeps, date: string) =>
  deps.t.periods.findOne({ start_date: periodStart(date) })

/** `module` boşsa elle girilen fiş. */
export async function checkPeriod(
  ctx: Ctx,
  date: string,
  period: PeriodRow | undefined,
  module?: string
): Promise<PeriodCheckDto> {
  if (!period)
    return module
      ? { open: true, status: 'undefined', reason: '' }
      : { open: false, status: 'undefined', reason: __('{date} mali yılı açılmamış', { date: date.slice(0, 4) }) }
  const name = periodName(date)
  if (period.status === 'locked')
    return { open: false, status: 'locked', reason: __('{name} muhasebe dönemi kilitli; bu tarihe kayıt yapılamaz', { name }) }
  if (period.status === 'soft_locked') {
    const manager = ctx.principal?.kind !== 'system' && (await ctx.can('accounting.period.lock'))
    return manager
      ? { open: true, status: 'soft_locked', reason: '' }
      : {
          open: false,
          status: 'soft_locked',
          reason: __('{name} muhasebe dönemi kapanışta; bu tarihe yalnızca muhasebe yöneticisi kayıt yapabilir', { name }),
        }
  }
  if (module && modulesOf(period).includes(module))
    return { open: false, status: 'open', reason: __('{name} dönemi bu modülün kayıtlarına kapalı', { name }) }
  return { open: true, status: 'open', reason: '' }
}

/**
 * Kaynak belgenin olayı bu döneme yazılabilir mi (iş kuralı 7, ikinci savunma hattı); yazılamazsa gerekçesi.
 * Yumuşak kilit engel değildir: belgeyi kaynak modülde kesinleştiren kullanıcının izni orada denetlenmiştir ya
 * da belge kilitten önce kesinleşmiştir.
 */
export function eventPeriodIssue(date: string, period: PeriodRow | undefined, module: string): string | undefined {
  if (!period) return __('{date} mali yılı açılmamış', { date: date.slice(0, 4) })
  const name = periodName(date)
  if (period.status === 'locked') return __('{name} muhasebe dönemi kilitli', { name })
  if (modulesOf(period).includes(module)) return __('{name} dönemi bu modülün kayıtlarına kapalı', { name })
  return undefined
}

async function toYear(deps: AccountingDeps, y: FiscalYearRow): Promise<FiscalYearDto> {
  const periods = await deps.t.periods.find({ fiscal_year_id: y.id }, { orderBy: [['month', 'asc']] })
  return {
    id: y.id,
    year: y.year,
    startDate: y.start_date,
    endDate: y.end_date,
    status: y.status,
    costSet: y.cost_set,
    version: y.version,
    periods: await Promise.all(
      periods.map(async (p) => ({
        id: p.id,
        name: periodName(p.start_date),
        month: p.month,
        startDate: p.start_date,
        endDate: p.end_date,
        status: p.status,
        lockedModules: modulesOf(p),
        entryCount: await deps.t.entries.count({ period_id: p.id }),
        draftCount: await deps.t.entries.count({ period_id: p.id, status: 'draft' }),
        version: p.version,
      }))
    ),
  }
}

function readCostSet(r: InputReader): CostSet {
  const v = r.text('costSet', { required: true })
  if (v && v !== '7A' && v !== '7B') r.issues.push({ path: 'costSet', message: __('7/A veya 7/B seçin') })
  return v as CostSet
}

export function periodHandlers(deps: AccountingDeps) {
  const loadPeriod = async (id: string) => {
    const p = await deps.t.periods.lockForUpdate({ id })
    if (!p) throw new NotFoundError(__('Dönem bulunamadı.'))
    const year = (await deps.t.years.findOne({ id: p.fiscal_year_id }))!
    if (year.status === 'closed') throw new ConflictError(__('{year} mali yılı kapalı; dönemleri değiştirilemez.', { year: year.year }))
    return p
  }

  const list: QueryHandlerRegistration<Record<string, never>, FiscalYearDto[]> = {
    query: ListFiscalYears,
    access: { permission: 'accounting.workspace.read' },
    async handle() {
      const years = await deps.t.years.find({}, { orderBy: [['year', 'desc']] })
      return Promise.all(years.map((y) => toYear(deps, y)))
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, FiscalYearDto> = {
    query: GetFiscalYear,
    access: { permission: 'accounting.workspace.read' },
    validate: validator(readId),
    async handle({ id }) {
      const year = await deps.t.years.findOne({ id })
      if (!year) throw new NotFoundError(__('Mali yıl bulunamadı.'))
      return toYear(deps, year)
    },
  }
  // Kaynak modüllerin kullanıcıları muhasebe izni taşımaz; yanıtta yalnızca dönemin açık olup olmadığı vardır.
  const isOpen: QueryHandlerRegistration<{ date: string; module?: string }, PeriodCheckDto> = {
    query: IsPeriodOpen,
    access: { public: true },
    validate: validator((r) => {
      const module = r.text('module')
      return {
        date: r.text('date', { required: true, pattern: DATE, patternMessage: __('YYYY-AA-GG') }) ?? '',
        ...(module ? { module } : {}),
      }
    }),
    handle: async (input, ctx) => checkPeriod(ctx, input.date, await findPeriod(deps, input.date), input.module),
  }
  const open: CommandHandlerRegistration<{ year: number; costSet: CostSet }, FiscalYearDto> = {
    command: OpenFiscalYear,
    access: { permission: 'accounting.settings.manage' },
    validate: validator((r) => ({
      year: r.int('year', { required: true, min: 2000, max: 2100 }) ?? 0,
      costSet: readCostSet(r),
    })),
    async handle(input, ctx) {
      const years = (await deps.t.years.find({})).map((y) => y.year)
      if (years.includes(input.year)) failOn([{ path: 'year', message: __('bu mali yıl zaten açık') }])
      if (years.length && !years.includes(input.year - 1) && !years.includes(input.year + 1))
        failOn([{ path: 'year', message: __('mali yıllar arasında boşluk olamaz') }])
      await loadChart(deps, ctx)
      if (!(await deps.t.rules.count({}))) await loadDefaultRules(deps, ctx)
      const now = ctx.now().toISOString()
      const stamp = { company_id: ctx.companyId!, version: 1, created_at: now, updated_at: now }
      const year: FiscalYearRow = {
        id: ctx.newId(),
        year: input.year,
        start_date: `${input.year}-01-01`,
        end_date: `${input.year}-12-31`,
        status: 'open',
        cost_set: input.costSet,
        ...stamp,
      }
      await deps.t.years.insert(year)
      for (const m of monthsOf(input.year))
        await deps.t.periods.insert({
          id: ctx.newId(),
          fiscal_year_id: year.id,
          month: m.month,
          start_date: m.startDate,
          end_date: m.endDate,
          status: 'open',
          locked_modules: '',
          ...stamp,
        })
      ctx.audit.resource(FISCAL_YEAR_RESOURCE, year.id, {
        year: { after: input.year },
        costSet: { after: input.costSet },
      })
      return toYear(deps, year)
    },
  }
  const changeCostSet: CommandHandlerRegistration<Ref & { costSet: CostSet }, FiscalYearDto> = {
    command: ChangeCostSet,
    access: { permission: 'accounting.settings.manage' },
    validate: validator((r) => ({ ...readRef(r), costSet: readCostSet(r) })),
    async handle(input, ctx) {
      const year = await deps.t.years.lockForUpdate({ id: input.id })
      if (!year) throw new NotFoundError(__('Mali yıl bulunamadı.'))
      for (const p of await deps.t.periods.find({ fiscal_year_id: year.id }))
        if (await deps.t.entries.count({ period_id: p.id }))
          throw new DomainError(__('{year} mali yılında fiş var; maliyet hesapları seçeneği yıl içinde değiştirilemez.', { year: year.year }))
      await deps.t.years.updateVersioned({ id: year.id }, input.version, {
        cost_set: input.costSet,
        updated_at: ctx.now().toISOString(),
      })
      ctx.audit.resource(FISCAL_YEAR_RESOURCE, year.id, { costSet: { before: year.cost_set, after: input.costSet } })
      return toYear(deps, (await deps.t.years.findOne({ id: year.id }))!)
    },
  }
  type LockInput = Ref & { mode: 'soft' | 'full' | 'modules'; modules?: readonly string[]; withEmpty?: boolean }
  const lock: CommandHandlerRegistration<LockInput, void> = {
    command: LockPeriod,
    access: { permission: 'accounting.period.lock' },
    validate: validator((r) => {
      const mode = r.text('mode', { required: true }) as LockInput['mode']
      if (mode && !['soft', 'full', 'modules'].includes(mode)) r.issues.push({ path: 'mode', message: __('geçersiz') })
      const modules = r.list('modules')
      if (mode === 'modules') {
        if (!modules.length) r.issues.push({ path: 'modules', message: __('en az bir modül seçin') })
        for (const m of modules)
          if (!(LOCKABLE as readonly string[]).includes(m))
            r.issues.push({ path: 'modules', message: __('{value} dönem kilidini desteklemiyor', { value: m }) })
      }
      return { ...readRef(r), mode, modules: mode === 'modules' ? modules : [], withEmpty: r.bool('withEmpty') ?? false }
    }),
    async handle(input, ctx) {
      const modules = input.modules ?? []
      const p = await loadPeriod(input.id)
      const name = periodName(p.start_date)
      if (p.status === 'locked') throw new ConflictError(__('{name} dönemi zaten kilitli.', { name }))
      if (p.status === 'soft_locked' && input.mode !== 'full')
        throw new ConflictError(__('{name} dönemi kapanışta; tam kilitleyin ya da önce açın.', { name }))
      if (input.mode === 'full') {
        const drafts = await deps.t.entries.count({ period_id: p.id, status: 'draft' })
        if (drafts)
          throw new DomainError(__('{name} döneminde {drafts} taslak fiş var; kilitlemeden önce kesinleştirin veya silin.', { name, drafts }))
      }
      const status = input.mode === 'full' ? 'locked' : input.mode === 'soft' ? 'soft_locked' : 'open'
      await deps.t.periods.updateVersioned({ id: p.id }, input.version, {
        status,
        locked_modules: modules.join(','),
        updated_at: ctx.now().toISOString(),
      })
      if (status === 'locked' && input.withEmpty)
        for (const earlier of await deps.t.periods.find({ fiscal_year_id: p.fiscal_year_id }, { orderBy: [['month', 'asc']] })) {
          if (earlier.start_date >= p.start_date || earlier.status === 'locked' || (await deps.t.entries.count({ period_id: earlier.id }))) continue
          await deps.t.periods.updateVersioned({ id: earlier.id }, earlier.version, { status: 'locked', locked_modules: '', updated_at: ctx.now().toISOString() })
          ctx.publish(PeriodLockedV1, { periodId: earlier.id, startDate: earlier.start_date, endDate: earlier.end_date, status: 'locked', modules: [] })
          await ctx.activity.note(PERIOD_RESOURCE, earlier.id, sourceText('{name}: fişi olmadığı için {later} ile birlikte kilitlendi.', { name: storedPeriodName(earlier.start_date), later: storedPeriodName(p.start_date) }))
        }
      if (status === 'locked') await renumberJournal(deps, p)
      ctx.publish(PeriodLockedV1, {
        periodId: p.id,
        startDate: p.start_date,
        endDate: p.end_date,
        status,
        modules,
      })
      ctx.audit.resource(PERIOD_RESOURCE, p.id, {
        status: { before: p.status, after: status },
        lockedModules: { before: p.locked_modules, after: modules.join(',') },
      })
      await ctx.activity.note(
        PERIOD_RESOURCE,
        p.id,
        input.mode === 'modules'
          ? sourceText('{name}: finans kayıtlarına kapatıldı.', { name: storedPeriodName(p.start_date) })
          : `${name}: ${status === 'locked' ? sourceText('kilitlendi') : sourceText('yumuşak kilitlendi')}.`
      )
    },
  }
  const reopen: CommandHandlerRegistration<Ref & { reason: string }, void> = {
    command: ReopenPeriod,
    access: { permission: 'accounting.period.reopen' },
    validate: validator((r) => ({ ...readRef(r), reason: r.text('reason', { required: true, max: 500 }) ?? '' })),
    async handle(input, ctx) {
      const p = await loadPeriod(input.id)
      const name = periodName(p.start_date)
      if (p.status === 'open' && !p.locked_modules) throw new ConflictError(__('{name} dönemi zaten açık.', { name }))
      await deps.t.periods.updateVersioned({ id: p.id }, input.version, {
        status: 'open',
        locked_modules: '',
        updated_at: ctx.now().toISOString(),
      })
      if (p.status === 'locked') await renumberJournal(deps, p)
      ctx.publish(PeriodReopenedV1, {
        periodId: p.id,
        startDate: p.start_date,
        endDate: p.end_date,
        reason: input.reason,
      })
      ctx.audit.resource(PERIOD_RESOURCE, p.id, {
        status: { before: p.status, after: 'open' },
        reason: { after: input.reason },
      })
      await ctx.activity.note(PERIOD_RESOURCE, p.id, sourceText('{name}: yeniden açıldı. Gerekçe: {reason}', { name: storedPeriodName(p.start_date), reason: input.reason }))
    },
  }
  return { queries: [list, get, isOpen], commands: [open, changeCostSet, lock, reopen] }
}
