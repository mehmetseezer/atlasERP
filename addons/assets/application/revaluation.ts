/**
 * Yeniden değerlemeler: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, Money, NotFoundError, ValidationError } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  openStates,
  pageInput,
  tablePage,
  localDate,
  type CommandHandlerRegistration,
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateRevaluation,
  DeleteRevaluation,
  GetRevaluation,
  ListRevaluations,
  PageRevaluations,
  UpdateRevaluation,
  PostRevaluation,
  RevaluationMachine,
  type RevaluationStatus,
  type RevaluationDto,
  type RevaluationInput,
  CanPostAssetOnDate,
  RevaluedV1,
} from '../contracts/index.ts'
import { CURRENCY, percentOf, PERIOD, periodEnd } from '../domain/depreciation.ts'
import { revaluationLines, total } from './revaluation-lines.ts'
import type { ScheduleTables } from './rows.ts'
import { postedLines } from './schedule.ts'
import { assertCaughtUp, changeValue, invalid, openAsset } from './value-change.ts'

export type RevaluationRow = {
  id: string
  company_id: string
  number: string
  period: string
  rate: string
  class_id: string | null
  cost_increase: string | null
  accumulated_increase: string | null
  notes: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'assets.revaluation.read' } as const
const CREATE = { permission: 'assets.revaluation.create' } as const
const UPDATE = { permission: 'assets.revaluation.update' } as const
const DELETE = { permission: 'assets.revaluation.delete' } as const
const RESOURCE = 'assets.revaluation'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const RevaluationSequence = {
  code: RESOURCE,
  pattern: 'YD-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Yeniden değerleme',
} as const
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/

export function toRevaluation(r: RevaluationRow): RevaluationDto {
  return {
    id: r.id,
    number: r.number,
    period: r.period,
    rate: r.rate,
    classId: r.class_id,
    costIncrease: r.cost_increase,
    accumulatedIncrease: r.accumulated_increase,
    notes: r.notes,
    status: r.status as RevaluationStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readRevaluationInput(r: InputReader): RevaluationInput {
  const period = r.text('period', { required: true, max: 7, pattern: PERIOD, patternMessage: 'YYYY-AA biçiminde dönem (örnek: 2026-12)' }) ?? ''
  const rate = r.text('rate', { required: true, max: 20, pattern: DECIMAL, patternMessage: 'en çok 4 ondalıklı sayı' })?.replace(',', '.') || undefined
  r.range('rate', rate, { min: '0.01', max: '1000' })
  const classId = r.text('classId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    period,
    rate: rate as string,
    ...(classId !== undefined ? { classId } : {}),
    notes,
  }
}

const columnsOf = (input: RevaluationInput) => ({
    period: input.period,
    rate: input.rate,
    class_id: input.classId ?? null,
    notes: input.notes ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/revaluation-refs.ts). */
export interface RevaluationRefs {
  classId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: RevaluationRefs, input: RevaluationInput, before?: RevaluationRow) {
  const links = [
    { path: 'classId', value: input.classId, old: before?.class_id, find: refs.classId },
  ]
  const issues: Array<{ path: string; message: string }> = []
  for (const { path, value, old, find } of links) {
    if (!value || value === old) continue
    const found = await find(value).catch((error: unknown) => {
      if (error instanceof NotFoundError) return undefined
      throw error
    })
    if (!found) issues.push({ path, message: 'kayıt bulunamadı' })
  }
  if (issues.length) throw new ValidationError('Geçersiz girdi', issues)
}

/** Geçmişte görünen alan farkı */
export const revaluationChanges = (before: RevaluationRow, after: RevaluationRow) =>
  auditDiff({ ...toRevaluation(before) }, { ...toRevaluation(after) }, ['period', 'rate', 'classId', 'costIncrease', 'accumulatedIncrease', 'notes', 'status'])

const statusLabel = (id: string) => RevaluationMachine.states.find((st) => st.id === id)?.label ?? id

/** Kayıt yalnızca başlangıç durumundayken düzenlenir ve silinir. */
function assertEditable(row: RevaluationRow) {
  if (row.status !== RevaluationMachine.initial)
    throw new ValidationError(
      `Yalnızca "${statusLabel(RevaluationMachine.initial)}" durumundaki kayıt değiştirilebilir (şu an: ${statusLabel(row.status)}).`,
      []
    )
}

type RevaluationTables = ScheduleTables & { readonly revaluations: ScopedTable<RevaluationRow> }

/** Bedeli, birikmiş amortismanı ve hurda değerini aynı oranla artırır (iş kuralı 5); dönemin amortismanı işlenmiş olmalıdır. */
async function revalue(t: RevaluationTables, ctx: HandlerContext, row: RevaluationRow) {
  const date = periodEnd(row.period)
  if (date > localDate(ctx.now())) throw invalid('period', 'değerleme dönem kapandıktan sonra yapılır')
  await ctx.extensions.require(CanPostAssetOnDate, { date })
  const lines = await revaluationLines(t, row)
  if (!lines.length) throw new ValidationError('Bu dönemde yeniden değerlenecek kıymet yok. Aynı yıl alınan ya da değerlenen kıymetler ile arazi ve arsalar değerlenmez.', [])
  for (const line of lines) {
    const asset = await openAsset(t, ctx, line.asset.id, date, 'period')
    await assertCaughtUp(t, asset, row.period, true)
    const posted = (await postedLines(t.depreciationLines, asset.id)).at(-1)
    if (posted && posted.period > row.period) throw invalid('period', `${asset.code}: ${posted.period} döneminin amortismanı kesinleşmiş; geçmişe dönük değerleme yapılamaz`)
    const salvage = Money.parse(asset.salvage_value ?? '0', CURRENCY)
    await changeValue(
      t,
      ctx,
      asset,
      { cost: line.costIncrease, accumulated: line.accumulatedIncrease, salvage: salvage.add(percentOf(salvage, row.rate)).toDecimalString() },
      {
        type: 'revaluation',
        happened_on: date,
        source_id: row.id,
        source_no: row.number,
        rate: row.rate,
        cost_before: line.cost.toDecimalString(),
        accumulated_before: line.accumulated.toDecimalString(),
      }
    )
  }
  ctx.publish(
    RevaluedV1,
    {
      revaluationId: row.id,
      number: row.number,
      date,
      rate: row.rate,
      lines: lines.map((l) => ({
        assetId: l.asset.id,
        classId: l.asset.class_id,
        accountGroup: l.accountGroup,
        costIncrease: l.costIncrease.toDecimalString(),
        accumulatedIncrease: l.accumulatedIncrease.toDecimalString(),
      })),
    },
    { aggregateId: row.id }
  )
  return { cost_increase: total(lines, 'costIncrease').toDecimalString(), accumulated_increase: total(lines, 'accumulatedIncrease').toDecimalString() }
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  t: RevaluationTables,
  command: CommandHandlerRegistration<{ id: string; version: number }, RevaluationDto>['command'],
  id: (typeof RevaluationMachine.transitions)[number]['id']
): CommandHandlerRegistration<{ id: string; version: number }, RevaluationDto> {
  const table = t.revaluations
  const step = RevaluationMachine.transitions.find((x) => x.id === id)!
  return {
    command: command,
    access: { permission: `assets.revaluation.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id: recordId, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError('Yeniden değerleme bulunamadı.')
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(`"${step.label}" bu durumda yapılamaz (şu an: ${statusLabel(before.status)}).`, [])
      const result = await revalue(t, ctx, before)
      const patch = { status: step.to, ...result, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: RevaluationRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, revaluationChanges(before, after))
      return toRevaluation(after)
    },
  }
}

export function revaluationQueryHandlers(table: ScopedTable<RevaluationRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, RevaluationDto[]> = {
    query: ListRevaluations,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toRevaluation)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<RevaluationDto>> = {
    query: PageRevaluations,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }], open: [{ status: { in: openStates(RevaluationMachine) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { number: 'number', period: 'period', classId: 'class_id' }
      )
      return { ...found, rows: found.rows.map(toRevaluation) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, RevaluationDto> = {
    query: GetRevaluation,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError('Yeniden değerleme bulunamadı.')
      return toRevaluation(row)
    },
  }
  return [list, page, get]
}

export function revaluationCommandHandlers(t: RevaluationTables, refs: RevaluationRefs) {
  const table = t.revaluations
  const create: CommandHandlerRegistration<RevaluationInput, RevaluationDto> = {
    command: CreateRevaluation,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readRevaluationInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const now = ctx.now().toISOString()
      const row: RevaluationRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(RevaluationSequence.code),
        ...columnsOf(input),
        cost_increase: null,
        accumulated_increase: null,
        status: RevaluationMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toRevaluation(row)
    },
  }

  const update: CommandHandlerRegistration<RevaluationInput & { id: string; version: number }, RevaluationDto> = {
    command: UpdateRevaluation,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readRevaluationInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError('Yeniden değerleme bulunamadı.')
      assertEditable(before)
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: RevaluationRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, revaluationChanges(before, after))
      return toRevaluation(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteRevaluation,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError('Yeniden değerleme bulunamadı.')
      assertEditable(row)
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.', { cause: error })
        throw error
      }
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove, transition(t, PostRevaluation, 'post')]
}
