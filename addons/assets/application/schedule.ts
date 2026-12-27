/**
 * Amortisman tablosu (Modül Kitapçığı assets, iş kuralları 1, 6 ve 7): kart kaydedilince planlanır, çalıştırma ya da
 * elden çıkarma dönemleri kesinleştirir. Hesap domain/depreciation.ts içindedir.
 */
import { DomainError, Money, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, type HandlerContext, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  DepreciationPostedV1,
  GetAssetSchedule,
  GetDepreciationRunLines,
  type DepreciationLineDto,
  type DepreciationRunLineDto,
} from '../contracts/index.ts'
import { CURRENCY, percentOf, periodOf, periodsBetween, planDepreciation, type DepreciationMethod } from '../domain/depreciation.ts'
import type { AssetEventRow, AssetRow, DepreciationLineRow, DepreciationRunRow, ScheduleTables } from './rows.ts'
import { groupOf } from './asset-class.ts'
import { loadSettings } from './settings.ts'


const tl = (text: string | null) => Money.parse(text ?? '0', CURRENCY)
const invalid = (path: string, message: string) => new ValidationError(__('Geçersiz girdi'), [{ path, message }])

export const postedLines = (lines: ScopedTable<DepreciationLineRow>, assetId: string) =>
  lines.find({ asset_id: assetId, status: 'posted' }, { orderBy: [['period', 'asc']] })

/** Kartın bugünkü bedeli: edinim bedeli, değer artışları ve yeniden değerleme farkı */
export const costOf = (row: Pick<AssetRow, 'acquisition_cost' | 'cost_adjustment'>) => tl(row.acquisition_cost).add(tl(row.cost_adjustment))
/** Birikmiş amortisman: kesinleşmiş satırlar ve yeniden değerlemede eklenen fark */
export const accumulatedOf = (row: Pick<AssetRow, 'accumulated_adjustment'>, posted: readonly DepreciationLineRow[]) =>
  sum(posted).add(tl(row.accumulated_adjustment))

/**
 * Kıst amortismanda son yıla kalan payın tutarı. Değer artışı girmez (kalan ömre yayılır), yeniden değerleme aynı
 * oranla artırır; hurda değeri kartta zaten artırılmış durur.
 */
function prorataBase(row: AssetRow, events: readonly AssetEventRow[]): Money {
  const cost = events.filter((e) => e.type === 'revaluation').reduce((c, e) => c.add(percentOf(c, e.rate!)), tl(row.acquisition_cost))
  return cost.subtract(tl(row.salvage_value))
}

/** Kesinleşmiş amortismanı olan kartta plana temel olan bu alanlar değişmez. */
const FIXED = [
  ['class_id', 'classId'],
  ['acquisition_date', 'acquisitionDate'],
  ['in_service_date', 'inServiceDate'],
  ['acquisition_cost', 'acquisitionCost'],
  ['is_passenger_car', 'isPassengerCar'],
  ['prorata', 'prorata'],
] as const satisfies ReadonlyArray<readonly [keyof AssetRow, string]>
const PLAN = [
  ['salvage_value', 'salvageValue'],
  ['useful_life_months', 'usefulLifeMonths'],
  ['method', 'method'],
] as const satisfies ReadonlyArray<readonly [keyof AssetRow, string]>

/** Kartın amortisman alanları: tutarlar, tarihler, kesinleşmiş amortismandan sonra kilitli alanlar. */
export function assertAssetRules(after: AssetRow, before: AssetRow | undefined, hasPosted: boolean): void {
  for (const [column, path] of [['acquisition_cost', 'acquisitionCost'], ['salvage_value', 'salvageValue']] as const)
    if (!/^\d+(\.\d{1,2})?$/.test(after[column] ?? '0')) throw invalid(path, __('eksi olmayan, en çok 2 ondalıklı tutar'))
  if (tl(after.acquisition_cost).isZero()) throw invalid('acquisitionCost', __('sıfırdan büyük olmalı'))
  if (tl(after.salvage_value).compare(costOf(after)) >= 0) throw invalid('salvageValue', __('kıymetin bedelinden küçük olmalı'))
  if (after.useful_life_months !== null && (after.useful_life_months < 1 || after.useful_life_months > 1200))
    throw invalid('usefulLifeMonths', __('1 ile 1200 ay arasında olmalı'))
  if (after.in_service_date && after.in_service_date < after.acquisition_date)
    throw invalid('inServiceDate', __('edinim tarihinden önce olamaz'))
  if (!before) return
  if (before.status !== 'draft' && !after.in_service_date) throw invalid('inServiceDate', __('kullanımdaki kıymette boş bırakılamaz'))
  const locked = before.status === 'fully_depreciated' ? [...FIXED, ...PLAN] : hasPosted ? FIXED : []
  const issues = locked
    .filter(([column]) => !same(before[column], after[column]))
    .map(([, path]) => ({ path, message: __('amortismanı kesinleşmiş kıymette değiştirilemez') }))
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
  if (before.status !== 'draft') assertInServiceRules(after)
}
/** "120000" ile "120000.00" aynı tutardır. */
const same = (a: string | number | null, b: string | number | null) =>
  a === b || (typeof a === 'string' && typeof b === 'string' && /^\d+(\.\d+)?$/.test(a) && /^\d+(\.\d+)?$/.test(b) && tl(a).equals(tl(b)))

/** Kullanımdaki kartın ek koşulları */
export function assertInServiceRules(row: AssetRow): void {
  if (row.useful_life_months === null) throw invalid('usefulLifeMonths', 'zorunlu')
  if (!row.method) throw invalid('method', 'zorunlu')
}

/** Kesinleşmemiş dönemleri kartın son değerleriyle yeniden planlar (iş kuralı 1). */
export async function replan(t: ScheduleTables, ctx: Pick<HandlerContext, 'newId'>, row: AssetRow): Promise<void> {
  if (row.status !== 'draft' && row.status !== 'in_service') return
  await t.depreciationLines.delete({ asset_id: row.id, status: 'planned' })
  if (!row.in_service_date || row.useful_life_months === null || !row.method) return
  const posted = await postedLines(t.depreciationLines, row.id)
  const settings = await loadSettings(t.settings)
  const events = await t.events.find({ asset_id: row.id }, { orderBy: [['happened_on', 'asc'], ['created_at', 'asc']] })
  const improved = events.filter((e) => e.type === 'improvement').at(-1)
  let plan
  try {
    plan = planDepreciation({
      cost: costOf(row),
      salvage: tl(row.salvage_value),
      method: row.method as DepreciationMethod,
      lifeMonths: row.useful_life_months,
      maxRate: settings.decliningMaxRate,
      start: periodOf(row.in_service_date),
      prorata: row.prorata === 1,
      prorataBase: prorataBase(row, events),
      accumulatedAdjustment: tl(row.accumulated_adjustment),
      ...(improved ? { notBefore: periodOf(improved.happened_on) } : {}),
      posted: posted.map((l) => ({ period: l.period, amount: tl(l.amount) })),
    })
  } catch (error) {
    if (error instanceof DomainError) throw new ValidationError(error.message, [], { cause: error })
    throw error
  }
  for (const l of plan)
    await t.depreciationLines.insert({
      id: ctx.newId(),
      company_id: row.company_id,
      asset_id: row.id,
      period: l.period,
      amount: l.amount.toDecimalString(),
      accumulated: l.accumulated.toDecimalString(),
      book_value: l.bookValue.toDecimalString(),
      status: 'planned',
      run_id: null,
      disposal_id: null,
    })
}

export interface DueAsset {
  readonly asset: AssetRow
  readonly lines: readonly DepreciationLineRow[]
  readonly amount: Money
}

/** Kullanımdaki kıymetlerin bu dönem ve öncesinde kesinleşmemiş satırları; geç girilen kartın geçmiş ayları da gelir. */
export async function dueUpTo(t: ScheduleTables, period: string): Promise<DueAsset[]> {
  const [first] = await t.depreciationLines.find({ status: 'planned' }, { orderBy: [['period', 'asc']], limit: 1 })
  if (!first || first.period > period) return []
  const assets = new Map((await t.assets.find({ status: 'in_service' }, { orderBy: [['code', 'asc']] })).map((a) => [a.id, a]))
  const byAsset = new Map<string, DepreciationLineRow[]>()
  for (const p of periodsBetween(first.period, period))
    for (const line of await t.depreciationLines.find({ status: 'planned', period: p }))
      if (assets.has(line.asset_id)) byAsset.set(line.asset_id, [...(byAsset.get(line.asset_id) ?? []), line])
  return [...assets.values()].flatMap((asset) => {
    const lines = byAsset.get(asset.id)
    return lines ? [{ asset, lines, amount: sum(lines) }] : []
  })
}
export const sum = (lines: ReadonlyArray<{ readonly amount: string }>) =>
  lines.reduce((total, l) => total.add(tl(l.amount)), Money.zero(CURRENCY))

/** Satırları kesinleştirir ve olayı yayımlar. `source`: çalıştırma ya da elden çıkarma. */
export async function postLines(
  t: ScheduleTables,
  ctx: HandlerContext,
  period: string,
  source: { readonly run_id: string } | { readonly disposal_id: string },
  sourceNo: string,
  due: readonly DueAsset[]
): Promise<Money> {
  for (const { lines } of due) for (const l of lines) await t.depreciationLines.update({ id: l.id }, { status: 'posted', ...source })
  const groups = new Map((await t.classes.find({})).map((c) => [c.id, groupOf(c)]))
  const total = due.reduce((s, d) => s.add(d.amount), Money.zero(CURRENCY))
  const sourceId = 'run_id' in source ? source.run_id : source.disposal_id
  if (!total.isZero())
    ctx.publish(
      DepreciationPostedV1,
      {
        period,
        sourceType: 'run_id' in source ? 'run' : 'disposal',
        sourceId,
        sourceNo,
        total: total.toDecimalString(),
        lines: due.map(({ asset, amount }) => ({
          assetId: asset.id,
          classId: asset.class_id,
          costCenter: asset.cost_center,
          accountGroup: groups.get(asset.class_id)!,
          amount: amount.toDecimalString(),
        })),
      },
      { aggregateId: sourceId }
    )
  return total
}

export function scheduleQueryHandlers(t: ScheduleTables & { depreciationRuns: ScopedTable<DepreciationRunRow> }) {
  const readId = (input: unknown) => {
    const r = new InputReader(input)
    const id = r.text('id', { required: true, pattern: ID }) ?? ''
    r.done()
    return { id }
  }
  const schedule: QueryHandlerRegistration<{ id: string }, DepreciationLineDto[]> = {
    query: GetAssetSchedule,
    access: { permission: 'assets.asset.read' },
    validate: readId,
    async handle({ id }) {
      return (await t.depreciationLines.find({ asset_id: id }, { orderBy: [['period', 'asc']] })).map((l) => ({
        period: l.period,
        amount: l.amount,
        accumulated: l.accumulated,
        bookValue: l.book_value,
        status: l.status as DepreciationLineDto['status'],
      }))
    },
  }
  const runLines: QueryHandlerRegistration<{ id: string }, DepreciationRunLineDto[]> = {
    query: GetDepreciationRunLines,
    access: { permission: 'assets.depreciation-run.read' },
    validate: readId,
    async handle({ id }) {
      const run = await t.depreciationRuns.findOne({ id })
      if (!run) return []
      const dto = (asset: AssetRow, amount: Money) => ({ assetId: asset.id, code: asset.code, name: asset.name, amount: amount.toDecimalString() })
      if (run.status === 'draft') return (await dueUpTo(t, run.period)).map((d) => dto(d.asset, d.amount))
      const byAsset = new Map<string, DepreciationLineRow[]>()
      for (const l of await t.depreciationLines.find({ run_id: id })) byAsset.set(l.asset_id, [...(byAsset.get(l.asset_id) ?? []), l])
      return (await t.assets.find({}, { orderBy: [['code', 'asc']] })).flatMap((a) => (byAsset.has(a.id) ? [dto(a, sum(byAsset.get(a.id)!))] : []))
    },
  }
  return [schedule, runLines]
}
