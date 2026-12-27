/**
 * Kartın değerini ya da yerini değiştiren işlerin ortak adımları: değer artışı, yeniden değerleme, transfer ve elden
 * çıkarma aynı olay tablosuna yazar; bedel değişince amortisman yeniden planlanır (Modül Kitapçığı assets, iş kuralı 5).
 */
import { Money, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { localDate, type HandlerContext } from '@atlas/sdk'
import { CURRENCY } from '../domain/depreciation.ts'
import type { AssetEventRow, AssetRow, ScheduleTables } from './rows.ts'
import { replan } from './schedule.ts'

export const invalid = (path: string, message: string) => new ValidationError(__('Geçersiz girdi'), [{ path, message }])

type EventInput = Pick<AssetEventRow, 'type' | 'happened_on' | 'source_id' | 'source_no'> & Partial<AssetEventRow>

export const recordEvent = (t: ScheduleTables, ctx: HandlerContext, asset: AssetRow, event: EventInput) =>
  t.events.insert({
    cost_delta: null,
    accumulated_delta: null,
    cost_before: null,
    accumulated_before: null,
    rate: null,
    from_location_id: null,
    to_location_id: null,
    from_custodian_id: null,
    to_custodian_id: null,
    from_cost_center: '',
    to_cost_center: '',
    note: '',
    ...event,
    id: ctx.newId(),
    company_id: asset.company_id,
    asset_id: asset.id,
    created_at: ctx.now().toISOString(),
  })

/** Kullanımdaki kıymeti kilitler; tarih gelecekte, kullanıma almadan ya da son değer değişikliğinden önce olamaz. */
export async function openAsset(t: ScheduleTables, ctx: HandlerContext, id: string, date: string, path: string): Promise<AssetRow> {
  const asset = await t.assets.lockForUpdate({ id })
  if (!asset) throw new NotFoundError(__('Sabit kıymet bulunamadı.'))
  if (asset.status !== 'in_service' && asset.status !== 'fully_depreciated')
    throw invalid('assetId', asset.status === 'draft' ? __('taslak kartın edinim bedeli doğrudan değiştirilir') : __('elden çıkarılmış kıymet değiştirilemez'))
  if (date > localDate(ctx.now())) throw invalid(path, 'gelecek tarih olamaz')
  if (date < asset.in_service_date!) throw invalid(path, __('kullanıma alma tarihinden önce olamaz'))
  const [later] = await t.events.select({ where: { asset_id: id, type: { in: ['improvement', 'revaluation'] } }, orderBy: [['happened_on', 'desc']], limit: 1 })
  if (later && later.happened_on > date) throw invalid(path, __('{source_no} işleminden ({happened_on}) önce olamaz', { source_no: later.source_no, happened_on: later.happened_on }))
  return asset
}

/** Değer, amortismanı işlenmiş aya kadar olan birikmiş tutar üzerinden değişir; eksik ay varsa önce çalıştırılmalıdır. */
export async function assertCaughtUp(t: ScheduleTables, asset: AssetRow, period: string, inclusive: boolean): Promise<void> {
  const [first] = await t.depreciationLines.find({ asset_id: asset.id, status: 'planned' }, { orderBy: [['period', 'asc']], limit: 1 })
  if (first && (inclusive ? first.period <= period : first.period < period))
    throw new ValidationError(__('{code} kıymetinin {period} dönemi amortismanı kesinleşmemiş; önce amortisman çalıştırın.', { code: asset.code, period: first.period }), [])
}

const plus = (text: string | null, delta: Money) => Money.parse(text ?? '0', CURRENCY).add(delta).toDecimalString()

/** Bedel (ve yeniden değerlemede birikmiş amortisman) farkını karta işler, olayı yazar, kalan ayları yeniden planlar. */
export async function changeValue(
  t: ScheduleTables,
  ctx: HandlerContext,
  asset: AssetRow,
  change: { readonly cost: Money; readonly accumulated?: Money; readonly salvage?: string; readonly life?: number },
  event: EventInput
): Promise<void> {
  const patch = {
    cost_adjustment: plus(asset.cost_adjustment, change.cost),
    ...(change.accumulated ? { accumulated_adjustment: plus(asset.accumulated_adjustment, change.accumulated) } : {}),
    ...(change.salvage ? { salvage_value: change.salvage } : {}),
    // Değer artışı amortismanı bitmiş kıymeti yeniden amortismana açar.
    ...(change.life ? { useful_life_months: change.life, status: 'in_service' } : {}),
    updated_at: ctx.now().toISOString(),
  }
  const version = await t.assets.updateVersioned({ id: asset.id }, asset.version, patch)
  await recordEvent(t, ctx, asset, {
    ...event,
    cost_delta: change.cost.toDecimalString(),
    accumulated_delta: change.accumulated?.toDecimalString() ?? null,
  })
  await replan(t, ctx, { ...asset, ...patch, version })
}
