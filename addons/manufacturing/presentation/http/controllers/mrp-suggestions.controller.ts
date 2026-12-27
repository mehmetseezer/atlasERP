/** Üretim · Planlama önerileri: liste, toplu kabul ve tek önerinin ayrıntısı. */
import { __, translated } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  AcceptMrpSuggestion,
  AcceptMrpSuggestions,
  CountMrpSuggestions,
  GetMrpSuggestion,
  IgnoreMrpSuggestions,
  MrpSuggestionKindOptions,
  MrpSuggestionStatusOptions,
  PageMrpSuggestions,
  ReopenMrpSuggestion,
  type MrpSuggestionDto,
  type MrpSuggestionFilter,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { KIND_TONES, demandView, dmy, docHref, mrpNames, num, profileHref } from '../mrp-view.ts'

const TABS: ReadonlyArray<{ id: string; label: string; filter: MrpSuggestionFilter }> = translated([
  { id: 'all', label: 'Bekleyen', filter: { status: 'new' } },
  { id: 'produce', label: 'Üretim', filter: { status: 'new', group: 'produce' } },
  { id: 'buy', label: 'Satın alma', filter: { status: 'new', group: 'buy' } },
  { id: 'actions', label: 'Açık belgeler', filter: { status: 'new', group: 'actions' } },
  { id: 'late', label: 'Yetişmeyenler', filter: { status: 'new', group: 'late' } },
  { id: 'accepted', label: 'Kabul edilen', filter: { status: 'accepted' } },
  { id: 'ignored', label: 'Yok sayılan', filter: { status: 'ignored' } },
])
const tabOf = (value: unknown) => TABS.find((t) => t.id === value) ?? TABS[0]!
const picked = (ctx: HttpRequestContext) => Object.keys(ctx.body).flatMap((key) => (key.startsWith('pick_') ? [key.slice(5)] : []))

const kindBadge = (s: MrpSuggestionDto) => ({ text: MrpSuggestionKindOptions.find((o) => o.value === s.kind)!.label, variant: KIND_TONES[s.kind] })
/** Satın alma belgesi tedarikçiyle konuşularak değişir; önerisi toplu kabul edilmez, tek tek işaretlenir. */
const isOutside = (s: MrpSuggestionDto) => !!s.order && s.order.type !== 'manufacturing.work-order'
const isPlanned = (s: MrpSuggestionDto) => s.kind === 'produce' || s.kind === 'buy'

function changeText(s: MrpSuggestionDto): string {
  if (!s.order) return ''
  if (s.kind === 'cancel') return __('{qty} miktarlı belgeye ihtiyaç kalmadı', { qty: num(s.order.qty) })
  if (s.kind === 'decrease') return __('Miktar {qty} yerine {qty2}', { qty: num(s.order.qty), qty2: num(s.qty) })
  return __('Tarih {date} yerine {dueDate}', { date: dmy(s.order.date), dueDate: dmy(s.dueDate) })
}

async function list(ctx: HttpRequestContext, tabId: unknown, failure: FormFailure | null, status?: number): Promise<HttpResponse> {
  const tab = tabOf(tabId)
  const [names, counts, canAccept] = await Promise.all([mrpNames(ctx), ctx.queries.ask(CountMrpSuggestions, {}), ctx.can('manufacturing.mrp.accept')])
  const fields = [
    { value: 'variantId', label: __('Ürün'), options: names.products },
    { value: 'warehouseId', label: __('Depo'), options: names.warehouses },
    { value: 'orderNo', label: __('Açık belge') },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageMrpSuggestions, { ...tab.filter, grid })
  const chosen = new Set(picked(ctx))
  const count: Readonly<Record<string, number>> = { all: counts.planned + counts.actions, produce: counts.produce, buy: counts.buy, actions: counts.actions, late: counts.late }
  const done = /^\d+$/.test(str(ctx.query.count)) ? Number(ctx.query.count) : 0
  const url = ctx.url('mrp-suggestions.index')
  return respond.view(
    'manufacturing::mrp/suggestions',
    {
      tab: tab.id,
      tabs: TABS.map((t) => ({ id: t.id, label: t.label, href: `${url}?tab=${t.id}`, active: t.id === tab.id, ...(t.id in count ? { count: count[t.id] } : {}) })),
      selectable: canAccept && tab.filter.status === 'new',
      failure,
      saved: done ? __('{done} öneri {saved}.', { done, saved: ctx.query.saved === 'ignore' ? __('yok sayıldı') : __('kabul edildi') }) : null,
      ...pageGrid(grid, page, fields, (s) => ({
        id: s.id,
        href: ctx.url('mrp-suggestions.show', { id: s.id }),
        pickable: !isOutside(s),
        checked: chosen.has(s.id),
        badge: kindBadge(s),
        product: names.product(s.variantId),
        warehouse: names.warehouse(s.warehouseId),
        qty: num(s.qty),
        start: dmy(s.startDate),
        due: dmy(s.dueDate),
        delay: s.delayDays ? __('{delayDays} gün', { delayDays: s.delayDays }) : '',
        // Açık belge önerisinde ne değişeceği, yeni öneride hangi talepten doğduğu yazılır.
        doc: s.order ? { no: s.order.no, href: docHref(s.order.type, s.order.id) } : null,
        reason: s.order ? changeText(s) : reasonText(ctx, s),
        result: s.result ? { no: s.result.no || __('Satın almaya iletildi'), href: docHref(s.result.type, s.result.id) } : null,
      })),
      links: { accept: ctx.url('mrp-suggestions.accept-selected'), ignore: ctx.url('mrp-suggestions.ignore-selected'), runs: ctx.url('mrp-runs.index') },
    },
    status
  )
}

function reasonText(ctx: HttpRequestContext, s: MrpSuggestionDto): string {
  const names = [...new Set(s.roots.map((r) => (r.kind === 'sales' || r.kind === 'work_order' ? r.no : demandView(ctx, r).label)))]
  return names.length > 3 ? __('{names} ve {count} diğer', { names: names.slice(0, 3).join(', '), count: names.length - 3 }) : names.join(', ')
}

export const index = (ctx: HttpRequestContext) => list(ctx, ctx.query.tab, null)

export function decide(id: 'accept' | 'ignore') {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const ids = picked(ctx)
    const tab = tabOf(ctx.body.tab).id
    try {
      const count = id === 'accept' ? (await ctx.commands.dispatch(AcceptMrpSuggestions, { ids })).accepted : (await ctx.commands.dispatch(IgnoreMrpSuggestions, { ids })).ignored
      return respond.redirect(`${ctx.url('mrp-suggestions.index')}?tab=${tab}&saved=${id}&count=${count}`)
    } catch (error) {
      const failure = formFailure(error)
      return list(ctx, tab, failure.fields.ids ? { ...failure, message: __('En az bir öneri seçin.') } : failure, 422)
    }
  }
}

interface Values {
  readonly qty: string
  readonly startDate: string
  readonly dueDate: string
}
async function detail(ctx: HttpRequestContext, s: MrpSuggestionDto, values: Values, failure: FormFailure | null, status?: number): Promise<HttpResponse> {
  const [names, canAccept, canBuy] = await Promise.all([mrpNames(ctx), ctx.can('manufacturing.mrp.accept'), ctx.can('purchase.requisition.read')])
  const pending = s.status === 'new' && canAccept
  const refs = (list: MrpSuggestionDto['demands']) => list.map((d) => ({ ...demandView(ctx, d), qty: num(d.qty) }))
  const url = (name: string) => ctx.url(`mrp-suggestions.${name}`, { id: s.id })
  const result = s.result && {
    text: s.kind === 'buy' ? __('İkmal önerisi satın almaya iletildi.') : isOutside(s) ? __('Belge değişikliği yapıldı olarak işaretlendi:') : s.kind === 'produce' ? __('Açılan iş emri:') : __('Değiştirilen iş emri:'),
    label: s.kind === 'buy' ? (canBuy ? __('İkmal önerilerini aç') : '') : s.result.no,
    href: s.kind === 'buy' ? (canBuy ? '/purchase/reorder-suggestions' : '') : docHref(s.result.type, s.result.id),
  }
  return respond.view(
    'manufacturing::mrp/suggestion',
    {
      title: `${kindBadge(s).text}: ${names.product(s.variantId)}`,
      badges: [kindBadge(s), { text: MrpSuggestionStatusOptions.find((o) => o.value === s.status)!.label, variant: s.status === 'accepted' ? 'success' : 'neutral' }],
      version: s.version,
      planned: isPlanned(s),
      editable: pending && isPlanned(s),
      canDecide: pending,
      canReopen: s.status === 'ignored' && canAccept,
      acceptText: s.kind === 'produce' ? __('İş emri aç') : s.kind === 'buy' ? __('Satın almaya ilet') : isOutside(s) ? __('Yapıldı işaretle') : __('İş emrine uygula'),
      outside: isOutside(s),
      values,
      failure,
      saved: ctx.query.saved === '1' ? __('Öneri işlendi.') : null,
      result,
      order: s.order && { no: s.order.no, href: docHref(s.order.type, s.order.id), change: changeText(s) },
      info: [
        { label: __('Depo'), value: names.warehouse(s.warehouseId) },
        { label: __('İhtiyaç tarihi'), value: dmy(s.neededDate) },
        { label: __('Gecikme'), value: s.delayDays ? __('{delayDays} gün', { delayDays: s.delayDays }) : __('Yok'), ...(s.delayDays ? { tone: 'danger' } : {}) },
        { label: __('Reçete seviyesi'), value: s.level ? String(s.level) : 'Mamul' },
        { label: __('Planlama'), value: s.runNo },
      ],
      demands: refs(s.demands),
      roots: refs(s.roots),
      links: { index: ctx.url('mrp-suggestions.index'), accept: url('accept'), ignore: url('ignore'), reopen: url('reopen'), profile: profileHref(ctx, s) },
    },
    status
  )
}
const valuesOf = (s: MrpSuggestionDto): Values => ({ qty: String(Number(s.qty)), startDate: s.startDate, dueDate: s.dueDate })

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const s = await ctx.queries.ask(GetMrpSuggestion, { id: ctx.params.id! })
  return detail(ctx, s, valuesOf(s), null)
}

async function act(ctx: HttpRequestContext, dispatch: (id: string) => Promise<unknown>, given?: Values): Promise<HttpResponse> {
  const id = ctx.params.id!
  try {
    await dispatch(id)
    return respond.redirect(`${ctx.url('mrp-suggestions.show', { id })}?saved=1`)
  } catch (error) {
    const failure = formFailure(error)
    const s = await ctx.queries.ask(GetMrpSuggestion, { id })
    return detail(ctx, s, given ?? valuesOf(s), failure, 422)
  }
}

export async function accept(ctx: HttpRequestContext): Promise<HttpResponse> {
  const given: Values = { qty: str(ctx.body.qty).trim(), startDate: str(ctx.body.startDate), dueDate: str(ctx.body.dueDate) }
  const edit = Object.fromEntries(Object.entries(given).filter(([, v]) => v)) as Partial<Values>
  return act(ctx, (id) => ctx.commands.dispatch(AcceptMrpSuggestion, { id, version: Number(ctx.body.version), ...edit }), Object.keys(edit).length ? given : undefined)
}
export const ignore = (ctx: HttpRequestContext) => act(ctx, (id) => ctx.commands.dispatch(IgnoreMrpSuggestions, { ids: [id] }))
export const reopen = (ctx: HttpRequestContext) => act(ctx, (id) => ctx.commands.dispatch(ReopenMrpSuggestion, { id }))
