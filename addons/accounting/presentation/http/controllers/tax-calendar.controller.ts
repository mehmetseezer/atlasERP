/** Genel muhasebe · Vergi · Vergi takvimi: beyanname günleri, ödenecek tutar ve verildi kaydı (ADR-0082). */
import { __, translated, decimalText } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  FileTaxReturn,
  GetTaxCalendar,
  GetTaxFiling,
  ReopenTaxReturn,
  SaveTaxFiling,
  type TaxFilingDetailDto,
  type TaxPartDto,
} from '../../../contracts/index.ts'
import { dmy, formFailure, str, trMoney, type FormFailure } from '../form-errors.ts'
import { VAT_RETURN_STATUS } from '../labels.ts'
import { TAX_STATE, dueText, taxName, taxPeriod } from '../signals.ts'

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const given = Number(/^20\d{2}$/.test(str(ctx.query.year)) ? ctx.query.year : 0)
  const first = await ctx.queries.ask(GetTaxCalendar, {})
  const current = Number(localDate(new Date()).slice(0, 4))
  const year = given || (first.years.includes(current) ? current : (first.years[0] ?? current))
  const canSetup = await ctx.can('accounting.settings.manage')
  const waiting = first.rows
  // Ocakta geçen yılın son dönemleri beklerken yalnızca yeni yılı göstermek işi gizler.
  const rows = first.started ? [...waiting, ...(await ctx.queries.ask(GetTaxCalendar, { year })).rows.filter((r) => !waiting.some((w) => w.id === r.id))] : []
  const self = ctx.url('tax-calendar.index')
  const view = (r: (typeof rows)[number]) => ({
    name: taxName(r),
    period: taxPeriod(r),
    due: dmy(r.dueDate),
    extended: r.extended,
    left: r.state === 'due' || r.state === 'late' ? dueText(r) : '',
    badge: TAX_STATE[r.state],
    filedOn: dmy(r.filedOn),
    amount: r.amount ? trMoney(r.amount) : '',
    href: ctx.url('tax-calendar.show', { id: r.id }),
  })
  return respond.view('accounting::tax-calendar/index', {
    started: first.started,
    hasYears: first.years.length > 0,
    canSetup,
    year,
    waiting: waiting.map(view),
    rows: rows.slice(waiting.length).map(view),
    links: { settings: `${ctx.url('settings.show')}#tax`, previous: first.years.includes(year - 1) ? `${self}?year=${year - 1}` : '', next: first.years.includes(year + 1) ? `${self}?year=${year + 1}` : '', periods: ctx.url('periods.index') },
  })
}

const PART: Record<TaxPartDto['key'], string> = translated({
  output: 'Hesaplanan KDV',
  deduction: 'İndirimler ve önceki dönemden devreden',
  reverse_charge: 'Sorumlu sıfatıyla KDV',
  taxes: 'Kesilen vergiler (360)',
  social_security: 'SGK primleri (361)',
  profit: 'Yıl başından vergi öncesi kâr',
  additions: 'İlaveler (kanunen kabul edilmeyen giderler)',
  deductions: 'İstisna ve indirimler',
  losses: 'Geçmiş yıl zararları',
  base: 'Matrah',
  tax: 'Hesaplanan vergi',
  credits: 'Yıl içinde kesilen vergiler',
  previous: 'Önceki dönemlerde beyan edilen geçici vergi',
})
const SAVED: Record<string, string> = translated({ file: 'Verildi olarak kaydedildi.', reopen: 'Verildi kaydı geri alındı.', save: 'Kaydedildi.' })
const INPUTS = ['additions', 'deductions', 'losses', 'credits'] as const

/** Ödemeyi finansta düzenli ödemeler ekranına hazır taşır; kullanıcı görüp kaydeder. */
function payLinks(d: TaxFilingDetailDto, amount: string): Array<{ text: string; href: string }> {
  const link = (text: string, purpose: string, name: string, value: string) => ({ text, href: `/finance/planned-payments/new?${new URLSearchParams({ kind: 'entry', frequency: 'once', purpose, name, nextDate: d.payBy, amount: value }).toString()}` })
  if (!d.payBy || !(Number(amount) > 0)) return []
  const name = `${taxName(d)}, ${taxPeriod(d)}`
  const premiums = d.suggestion?.parts.find((p) => p.key === 'social_security')?.amount ?? '0'
  // SGK primi vergiden ayrı ödenir; beyan edilen tutar kayıtlardakinden farklıysa bölünmeden taşınır.
  if (d.kind === 'withholding' && Number(premiums) > 0 && amount === d.suggestion!.amount)
    return [
      ...(Number(d.suggestion!.parts[0]!.amount) > 0 ? [link(__('Vergi ödemesini planla'), 'tax', name, d.suggestion!.parts[0]!.amount)] : []),
      link(__('SGK ödemesini planla'), 'social_security', __('SGK primi, {period}', { period: taxPeriod(d) }), premiums),
    ]
  return [link(__('Ödemeyi planla'), d.kind === 'provisional' ? 'provisional_tax' : 'tax', name, amount)]
}

async function page(ctx: HttpRequestContext, extra: { failure?: FormFailure; form?: 'file' | 'save' } = {}): Promise<HttpResponse> {
  const id = ctx.params.id!
  const [d, canPlan] = await Promise.all([ctx.queries.ask(GetTaxFiling, { id }), ctx.can('finance.planned-payment.manage')])
  const filed = d.state === 'filed'
  const ended = d.state !== 'upcoming'
  const worksheet = (d.kind === 'provisional' || d.kind === 'annual') && !!d.suggestion
  const amount = filed ? d.amount : (d.suggestion?.amount ?? '')
  const saved = extra.failure ? '' : (SAVED[str(ctx.query.saved)] ?? '')
  const failed = extra.failure && extra.form
  return respond.view(
    'accounting::tax-calendar/show',
    {
      ...(extra.failure ? { failure: extra.failure } : {}),
      ...(saved ? { saved } : {}),
      version: d.version,
      name: taxName(d),
      period: taxPeriod(d),
      due: dmy(d.dueDate),
      left: filed || d.state === 'none' || d.state === 'upcoming' ? '' : dueText(d),
      extended: d.extended,
      badge: TAX_STATE[d.state],
      filed,
      ended,
      none: d.state === 'none',
      isLedger: d.kind === 'e_ledger',
      filing: { on: dmy(d.filedOn), reference: d.reference, amount: d.amount ? trMoney(d.amount) : '', note: d.note },
      amount: amount ? trMoney(amount) : '',
      rate: d.suggestion?.rate ? decimalText(d.suggestion.rate) : '',
      parts: (d.suggestion?.parts ?? []).map((p) => ({ label: PART[p.key], amount: trMoney(p.amount), strong: p.key === 'base' || p.key === 'tax' })),
      worksheet,
      unlocked: d.unlocked.join(', '),
      vat: d.periodId ? { href: ctx.url('vat-returns.show', { id: d.periodId }), badge: VAT_RETURN_STATUS[d.vatReturnStatus || 'none'], final: d.vatReturnStatus === 'final' } : null,
      values: {
        filedOn: failed === 'file' ? str(ctx.body.filedOn) : localDate(new Date()),
        reference: failed === 'file' ? str(ctx.body.reference) : '',
        amount: failed === 'file' ? str(ctx.body.amount) : amount ? decimalText(amount) : '',
        note: failed === 'file' ? str(ctx.body.note) : d.note,
        dueDate: failed === 'save' ? str(ctx.body.dueDate) : d.extended ? d.dueDate : '',
        ...Object.fromEntries(INPUTS.map((k) => [k, failed === 'save' ? str(ctx.body[k]) : decimalText(d.inputs[k])])),
      },
      saveOpen: failed === 'save',
      pay: canPlan && (filed || ended) ? payLinks(d, amount) : [],
      links: { index: `${ctx.url('tax-calendar.index')}?year=${d.period.slice(0, 4)}`, ...Object.fromEntries((['file', 'reopen', 'save'] as const).map((a) => [a, ctx.url(`tax-calendar.${a}`, { id })])) },
    },
    extra.failure ? 422 : 200
  )
}
export const show = (ctx: HttpRequestContext) => page(ctx)

async function run(ctx: HttpRequestContext, saved: 'file' | 'reopen' | 'save', action: (ref: { id: string; version: number }) => Promise<unknown>): Promise<HttpResponse> {
  const id = ctx.params.id!
  try {
    await action({ id, version: Number(ctx.body.version) || 0 })
  } catch (error) {
    return page(ctx, { failure: formFailure(error), ...(saved === 'reopen' ? {} : { form: saved }) })
  }
  return respond.redirect(`${ctx.url('tax-calendar.show', { id })}?saved=${saved}`)
}
const body = (ctx: HttpRequestContext, key: string) => str(ctx.body[key]).trim()
export const file = (ctx: HttpRequestContext) =>
  run(ctx, 'file', (ref) => ctx.commands.dispatch(FileTaxReturn, { ...ref, filedOn: body(ctx, 'filedOn'), reference: body(ctx, 'reference'), amount: body(ctx, 'amount'), note: body(ctx, 'note') }))
export const reopen = (ctx: HttpRequestContext) => run(ctx, 'reopen', (ref) => ctx.commands.dispatch(ReopenTaxReturn, ref))
export const save = (ctx: HttpRequestContext) =>
  run(ctx, 'save', (ref) =>
    ctx.commands.dispatch(SaveTaxFiling, { ...ref, dueDate: body(ctx, 'dueDate'), ...Object.fromEntries(INPUTS.filter((k) => ctx.body[k] !== undefined).map((k) => [k, body(ctx, k)])) })
  )
