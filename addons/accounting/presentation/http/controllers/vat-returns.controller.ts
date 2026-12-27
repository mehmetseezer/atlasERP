/** Genel muhasebe · Vergi · KDV hazırlık: dönem listesi, beyanname tablosu, elle satır, kesinleştirme ve CSV. */
import { __, translated } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  FinalizeVatReturn,
  GetVatReturn,
  ListVatReturns,
  ReopenVatReturn,
  SaveVatReturn,
  type VatAdjustmentDto,
  type VatReturnDto,
  type VatReturnRowDto,
} from '../../../contracts/index.ts'
import { formFailure, rateLabel, str, trMoney, type FormFailure } from '../form-errors.ts'
import { VAT_RETURN_STATUS } from '../labels.ts'
import { csv } from './reports.controller.ts'

const amount = (v: string) => (/[1-9]/.test(v) ? trMoney(v) : '')
const url = (ctx: HttpRequestContext, name: string) => ctx.url(`vat-returns.${name}`, { id: ctx.params.id! })

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const year = /^20\d{2}$/.test(str(ctx.query.year)) ? Number(ctx.query.year) : undefined
  const periods = await ctx.queries.ask(ListVatReturns, year ? { year } : {})
  const today = localDate(new Date())
  const shown = Number(periods[0]?.endDate.slice(0, 4) ?? year ?? today.slice(0, 4))
  const self = ctx.url('vat-returns.index')
  return respond.view('accounting::vat-returns/index', {
    year: shown,
    links: { previous: `${self}?year=${shown - 1}`, next: `${self}?year=${shown + 1}` },
    rows: periods.map((p) => ({
      name: p.periodName,
      badge: p.endDate >= today && p.status === 'none' ? { text: __('Dönem sürüyor'), variant: 'neutral' } : VAT_RETURN_STATUS[p.status],
      payable: amount(p.payable),
      carriedOut: amount(p.carriedOut),
      href: ctx.url('vat-returns.show', { id: p.periodId }),
    })),
  })
}

const SECTIONS: ReadonlyArray<readonly [VatReturnRowDto['section'], string]> = translated([
  ['taxable', 'Tevkifat uygulanmayan işlemler'],
  ['withheld', 'Kısmi tevkifat uygulanan işlemler'],
  ['other', 'Diğer işlemler'],
  ['exempt', 'KDV hesaplanmayan ve istisna işlemler'],
  ['deduction', 'Bu döneme ait indirimler'],
  ['reverse_charge', '2 No.lu beyanname: sorumlu sıfatıyla KDV'],
])
function labelOf(r: VatReturnRowDto): string {
  if (r.kind === 'manual') return r.description
  if (r.kind === 'reverse_charge') return __('Sorumlu sıfatıyla beyan edilerek ödenen KDV')
  const rate = r.rate ? ` ${rateLabel(r.rate)}` : ''
  if (r.section === 'withheld' || r.section === 'reverse_charge') return __('Tevkifat {code}{rate}', { code: r.code || 'kodsuz', rate })
  if (r.section === 'exempt') return r.code ? __('İstisna {code}', { code: r.code }) : __('KDV oranı sıfır')
  const names: Record<string, string> = { sale: __('Satışlar'), purchase: __('Alışlar'), sale_return: __('Satıştan iadeler'), purchase_return: __('Alıştan iadeler') }
  return `${names[r.kind]}${rate}`
}
const SOURCE: Record<VatReturnDto['carriedInSource'], string> = translated({
  manual: 'Elle girildi',
  previous: 'Önceki dönemin hazırlığından',
  ledger: '190 hesabının dönem başı bakiyesinden',
})
const SAVED: Record<string, string> = translated({
  carried: 'Önceki dönem devri kaydedildi.',
  rows: 'Satırlar güncellendi.',
  finalize: 'Hazırlık kesinleşti; sonradan değişen belgeler bu tabloyu etkilemez.',
  reopen: 'Hazırlık yeniden açıldı; tablo güncel belgelerden hesaplanıyor.',
})

async function page(ctx: HttpRequestContext, failure?: FormFailure): Promise<HttpResponse> {
  const v = await ctx.queries.ask(GetVatReturn, { id: ctx.params.id! })
  const saved = failure ? undefined : SAVED[str(ctx.query.saved)]
  const final = v.status === 'final'
  // Elle satırlar tabloda bölüm sırasındadır; bölüm içinde giriş sırası korunur.
  const queue = v.adjustments.map((a, i) => ({ section: a.section as string, i }))
  const indexOf = (section: string) => queue.splice(queue.findIndex((q) => q.section === section), 1)[0]!.i
  const rows = v.rows.map((r) => ({
    section: r.section,
    label: labelOf(r),
    count: r.count || '',
    base: amount(r.base),
    vat: amount(r.vat),
    withheld: amount(r.withheld),
    declared: trMoney(r.declared),
    remove: r.kind === 'manual' && !final ? ctx.url('vat-returns.unadjust', { id: v.periodId, index: String(indexOf(r.section)) }) : '',
  }))
  return respond.view(
    'accounting::vat-returns/show',
    {
      ...(failure ? { failure } : {}),
      ...(saved ? { saved } : {}),
      values: failure ? { section: str(ctx.body.section), description: str(ctx.body.description), base: str(ctx.body.base), vat: str(ctx.body.vat) } : {},
      name: v.periodName,
      final,
      version: v.version,
      badge: VAT_RETURN_STATUS[v.status],
      problem: v.problem,
      tiles: [
        { title: __('Hesaplanan KDV'), value: trMoney(v.output), icon: 'ti ti-arrow-up' },
        { title: __('İndirimler toplamı'), value: trMoney(v.deduction), icon: 'ti ti-arrow-down' },
        /[1-9]/.test(v.carriedOut)
          ? { title: __('Sonraki döneme devreden'), value: trMoney(v.carriedOut), icon: 'ti ti-arrow-forward' }
          : { title: __('Ödenecek KDV'), value: trMoney(v.payable), icon: 'ti ti-receipt-2' },
        { title: __('2 No.lu beyanname KDV’si'), value: trMoney(v.reverseCharge), icon: 'ti ti-file-invoice' },
      ],
      sections: SECTIONS.map(([key, title]) => ({ title, rows: rows.filter((r) => r.section === key) })).filter((s) => s.rows.length),
      carried: { value: v.carriedInSource === 'manual' ? v.carriedIn : '', text: trMoney(v.carriedIn), source: SOURCE[v.carriedInSource] },
      checks: v.checks.map((c) => ({
        account: c.accountCode,
        expected: trMoney(c.expected),
        ledger: trMoney(c.ledger),
        difference: trMoney(c.difference),
        ok: !/[1-9]/.test(c.difference),
      })),
      links: {
        index: `${ctx.url('vat-returns.index')}?year=${v.endDate.slice(0, 4)}`,
        carried: url(ctx, 'carried'),
        adjust: url(ctx, 'adjust'),
        finalize: url(ctx, 'finalize'),
        reopen: url(ctx, 'reopen'),
        export: url(ctx, 'export'),
      },
    },
    failure ? 422 : 200
  )
}
export const show = (ctx: HttpRequestContext) => page(ctx)

async function run(ctx: HttpRequestContext, saved: string, action: () => Promise<unknown>): Promise<HttpResponse> {
  try {
    await action()
  } catch (error) {
    const failure = formFailure(error)
    // Yeni satırın hataları `adjustments.<sıra>.<alan>` yolundadır; form alanı son parçadır.
    const fields = Object.fromEntries(Object.entries(failure.fields).map(([k, m]) => [k.split('.').at(-1)!, m]))
    return page(ctx, { ...failure, fields })
  }
  return respond.redirect(`${url(ctx, 'show')}?saved=${saved}`)
}
const ref = (ctx: HttpRequestContext) => ({ periodId: ctx.params.id!, version: Number(ctx.body.version) || 0 })
/** Devir ve satırlar birlikte kaydedilir; ekran birini değiştirirken diğerini korur. */
async function save(ctx: HttpRequestContext, patch: (v: VatReturnDto) => { carriedIn?: string; adjustments?: readonly VatAdjustmentDto[] }) {
  const v = await ctx.queries.ask(GetVatReturn, { id: ctx.params.id! })
  const { carriedIn = v.carriedInSource === 'manual' ? v.carriedIn : '', adjustments = v.adjustments } = patch(v)
  return ctx.commands.dispatch(SaveVatReturn, { ...ref(ctx), adjustments, ...(carriedIn ? { carriedIn } : {}) })
}

export const saveCarried = (ctx: HttpRequestContext) =>
  run(ctx, 'carried', () => save(ctx, () => ({ carriedIn: str(ctx.body.carriedIn).trim() })))
export const addAdjustment = (ctx: HttpRequestContext) =>
  run(ctx, 'rows', () =>
    save(ctx, (v) => ({
      adjustments: [
        ...v.adjustments,
        {
          section: str(ctx.body.section) as VatAdjustmentDto['section'],
          description: str(ctx.body.description),
          base: str(ctx.body.base).trim(),
          vat: str(ctx.body.vat).trim(),
        },
      ],
    }))
  )
export const removeAdjustment = (ctx: HttpRequestContext) =>
  run(ctx, 'rows', () => save(ctx, (v) => ({ adjustments: v.adjustments.filter((_, i) => String(i) !== ctx.params.index) })))
export const finalize = (ctx: HttpRequestContext) => run(ctx, 'finalize', () => ctx.commands.dispatch(FinalizeVatReturn, ref(ctx)))
export const reopen = (ctx: HttpRequestContext) => run(ctx, 'reopen', () => ctx.commands.dispatch(ReopenVatReturn, ref(ctx)))

export async function exportCsv(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = await ctx.queries.ask(GetVatReturn, { id: ctx.params.id! })
  const titles = new Map(SECTIONS)
  const total = (label: string, value: string) => [__('Toplam'), label, '', '', '', '', value]
  return csv(
    `kdv-hazirlik-${v.endDate.slice(0, 7)}`,
    [__('Bölüm'), __('Satır'), __('Belge sayısı'), __('Matrah (TRY)'), 'KDV (TRY)', __('Tevkif edilen (TRY)'), __('Beyan edilen (TRY)')],
    [
      ...v.rows.map((r) => [titles.get(r.section)!, labelOf(r), r.count ? String(r.count) : '', r.base, r.vat, r.withheld, r.declared]),
      total(__('Hesaplanan KDV'), v.output),
      total(__('Önceki dönemden devreden KDV'), v.carriedIn),
      total(__('İndirimler toplamı'), v.deduction),
      total(__('Ödenecek KDV'), v.payable),
      total(__('Sonraki döneme devreden KDV'), v.carriedOut),
      total('2 No.lu beyanname KDV’si', v.reverseCharge),
    ]
  )
}
