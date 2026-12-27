/**
 * Amortisman çalıştırmaları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __, translated } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  localDate,
  type CommandHandlerRegistration,
  type HandlerContext,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateDepreciationRun,
  DeleteDepreciationRun,
  GetDepreciationRun,
  ListDepreciationRuns,
  UpdateDepreciationRun,
  PostDepreciationRun,
  DepreciationRunMachine,
  type DepreciationRunStatus,
  type DepreciationRunDto,
  type DepreciationRunInput,
  CanPostAssetOnDate,
} from '../contracts/index.ts'
import { PERIOD, periodOf, periodEnd } from '../domain/depreciation.ts'
import { dueUpTo, postLines, type DueAsset } from './schedule.ts'
import type { DepreciationRunRow, ScheduleTables } from './rows.ts'

export type { DepreciationRunRow } from './rows.ts'

const READ = { permission: 'assets.depreciation-run.read' } as const
const CREATE = { permission: 'assets.depreciation-run.create' } as const
const UPDATE = { permission: 'assets.depreciation-run.update' } as const
const DELETE = { permission: 'assets.depreciation-run.delete' } as const
const RESOURCE = 'assets.depreciation-run'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const DepreciationRunSequence = translated({
  code: RESOURCE,
  pattern: 'AM-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Amortisman çalıştırması',
} as const)

export function toDepreciationRun(r: DepreciationRunRow): DepreciationRunDto {
  return {
    id: r.id,
    number: r.number,
    period: r.period,
    total: r.total,
    notes: r.notes,
    status: r.status as DepreciationRunStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readDepreciationRunInput(r: InputReader): DepreciationRunInput {
  const period = r.text('period', { required: true, max: 7, pattern: PERIOD, patternMessage: __('YYYY-AA biçiminde dönem (örnek: 2026-01)') }) ?? ''
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    period,
    notes,
  }
}

const columnsOf = (input: DepreciationRunInput) => ({
    period: input.period,
    notes: input.notes ?? '',
})

/** Geçmişte görünen alan farkı */
export const depreciationRunChanges = (before: DepreciationRunRow, after: DepreciationRunRow) =>
  auditDiff({ ...toDepreciationRun(before) }, { ...toDepreciationRun(after) }, ['period', 'total', 'notes', 'status'])

const statusLabel = (id: string) => DepreciationRunMachine.states.find((st) => st.id === id)?.label ?? id

/** Kayıt yalnızca başlangıç durumundayken düzenlenir ve silinir. */
function assertEditable(row: DepreciationRunRow) {
  if (row.status !== DepreciationRunMachine.initial)
    throw new ValidationError(
      __('Yalnızca "{initial}" durumundaki kayıt değiştirilebilir (şu an: {status}).', { initial: statusLabel(DepreciationRunMachine.initial), status: statusLabel(row.status) }),
      []
    )
}

type RunTables = ScheduleTables & { readonly depreciationRuns: ScopedTable<DepreciationRunRow> }

/** Dönemin tek çalıştırması olur; dönemler sırayla kesinleşir ve gelecek dönem kesinleşmez (iş kuralı 6). */
async function assertPeriod(t: RunTables, ctx: Pick<HandlerContext, 'now'>, period: string, selfId?: string) {
  const fail = (message: string) => new ValidationError(__('Geçersiz girdi'), [{ path: 'period', message }])
  const same = await t.depreciationRuns.findOne({ period })
  if (same && same.id !== selfId)
    throw fail(__('bu dönemin çalıştırması var: {number} ({status})', { number: same.number, status: statusLabel(same.status) }))
  if (period > periodOf(localDate(ctx.now()))) throw fail(__('gelecek dönem seçilemez'))
  const [last] = await t.depreciationRuns.find({ status: 'posted' }, { orderBy: [['period', 'desc']], limit: 1 })
  if (last && last.period > period) throw fail(__('{period} dönemi kesinleşmiş; daha eski dönem çalıştırılamaz', { period: last.period }))
}

/** Planlı satırı kalmayan kıymetin amortismanı bitmiştir; kart aktif kalır. */
async function finishAssets(t: RunTables, ctx: Pick<HandlerContext, 'now'>, due: readonly DueAsset[]) {
  for (const { asset } of due) {
    if (await t.depreciationLines.count({ asset_id: asset.id, status: 'planned' })) continue
    await t.assets.updateVersioned({ id: asset.id }, asset.version, { status: 'fully_depreciated', updated_at: ctx.now().toISOString() })
  }
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  t: RunTables,
  command: CommandHandlerRegistration<{ id: string; version: number }, DepreciationRunDto>['command'],
  id: (typeof DepreciationRunMachine.transitions)[number]['id']
): CommandHandlerRegistration<{ id: string; version: number }, DepreciationRunDto> {
  const table = t.depreciationRuns
  const step = DepreciationRunMachine.transitions.find((x) => x.id === id)!
  return {
    command: command,
    access: { permission: `assets.depreciation-run.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id: recordId, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Amortisman çalıştırması bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      await assertPeriod(t, ctx, before.period, before.id)
      await ctx.extensions.require(CanPostAssetOnDate, { date: periodEnd(before.period) })
      const due = await dueUpTo(t, before.period)
      if (!due.length) throw new ValidationError(__('{period} dönemine kadar kesinleşecek amortisman yok.', { period: before.period }), [])
      const total = await postLines(t, ctx, before.period, { run_id: before.id }, before.number, due)
      await finishAssets(t, ctx, due)
      const patch = { status: step.to, total: total.toDecimalString(), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: DepreciationRunRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, depreciationRunChanges(before, after))
      return toDepreciationRun(after)
    },
  }
}

export function depreciationRunQueryHandlers(table: ScopedTable<DepreciationRunRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, DepreciationRunDto[]> = {
    query: ListDepreciationRuns,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toDepreciationRun)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, DepreciationRunDto> = {
    query: GetDepreciationRun,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Amortisman çalıştırması bulunamadı.'))
      return toDepreciationRun(row)
    },
  }
  return [list, get]
}

export function depreciationRunCommandHandlers(t: RunTables) {
  const table = t.depreciationRuns
  const create: CommandHandlerRegistration<DepreciationRunInput, DepreciationRunDto> = {
    command: CreateDepreciationRun,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readDepreciationRunInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertPeriod(t, ctx, input.period)
      const now = ctx.now().toISOString()
      const row: DepreciationRunRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(DepreciationRunSequence.code),
        ...columnsOf(input),
        total: null,
        status: DepreciationRunMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toDepreciationRun(row)
    },
  }

  const update: CommandHandlerRegistration<DepreciationRunInput & { id: string; version: number }, DepreciationRunDto> = {
    command: UpdateDepreciationRun,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readDepreciationRunInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Amortisman çalıştırması bulunamadı.'))
      assertEditable(before)
      await assertPeriod(t, ctx, input.period, before.id)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: DepreciationRunRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, depreciationRunChanges(before, after))
      return toDepreciationRun(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteDepreciationRun,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Amortisman çalıştırması bulunamadı.'))
      assertEditable(row)
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove, transition(t, PostDepreciationRun, 'post')]
}
