/** Finans · Ödenecekler ve düzenli ödemeler (ADR-0081). */
import { __, decimalText } from '@atlas/kernel'
import { localDate, respond, sumDecimals, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreatePlannedPayment,
  DeletePlannedPayment,
  GetPayables,
  GetPlannedPayment,
  GetTreasuryLookups,
  GetVendorBillLookups,
  ListPlannedPayments,
  PayPlannedPayment,
  PlannedFrequencyOptions,
  PlannedKindOptions,
  SkipPlannedPayment,
  UpdatePlannedPayment,
  type PayableBucketDto,
  type PayableKindDto,
  type PayableRowDto,
  type PlannedKindDto,
  type PlannedPaymentDto,
  type PlannedPaymentInput,
} from '../../../contracts/index.ts'
import { accountInput, accountOptions, accountValue, purposeLabel, purposeOptions } from '../accounts.ts'
import { dmy, formFailure, str, trMoney, type FormFailure } from '../form-errors.ts'
import { addDays } from '../signals.ts'

const DAYS = [7, 30, 90]
const kindText = (): Record<PayableKindDto, string> => ({ bill: __('Fatura'), request: __('Ödeme talebi'), instrument: __('Çek / senet'), planned: __('Düzenli ödeme') })
const bucketBadge = (): Record<PayableBucketDto, { text: string; variant: string }> => ({
  overdue: { text: __('Gecikti'), variant: 'danger' },
  week: { text: __('Bu hafta'), variant: 'warning' },
  next: { text: __('Gelecek hafta'), variant: 'info' },
  later: { text: __('Sonra'), variant: 'neutral' },
})

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const days = DAYS.find((d) => String(d) === ctx.query.days) ?? 30
  const [data, canPay, canRequestPay, canRun, bills] = await Promise.all([
    ctx.queries.ask(GetPayables, { days }),
    ctx.can('finance.payment.create'),
    ctx.can('finance.payment-request.pay'),
    ctx.can('finance.payment.create'),
    ctx.can('finance.vendor-bill.read'),
  ])
  const self = ctx.url('payables.index')
  const kinds = kindText()
  const buckets = bucketBadge()
  const href = (r: PayableRowDto) =>
    r.kind === 'bill'
      ? bills ? ctx.url('bills.show', { id: r.id }) : ''
      : r.kind === 'request'
        ? ctx.url('payment-requests.index')
        : r.kind === 'instrument'
          ? ctx.url('issued-instruments.show', { id: r.id })
          : ctx.url('planned-payments.show', { id: r.id })
  const action = (r: PayableRowDto) => {
    if (r.holdReason) return bills ? { text: __('İncele'), href: `${href(r)}` } : null
    if (r.run) return { text: __('Öneri {number}', { number: r.run.number }), href: ctx.url('payment-runs.show', { id: r.run.id }) }
    if (r.kind === 'bill') return canPay ? { text: __('Öde'), href: `${ctx.url('payments.new')}?invoice=${r.id}&side=purchase` } : null
    if (r.kind === 'request') return canRequestPay ? { text: __('Öde'), href: href(r) } : null
    if (r.kind === 'planned') return { text: r.partnerId ? __('Aç') : __('Öde'), href: `${href(r)}${r.partnerId ? '' : '#pay'}` }
    return null
  }
  const now = [data.totals.overdue, data.totals.week]
  return respond.view('finance::payables/index', {
    canRun,
    days,
    views: DAYS.map((d) => ({ label: __('{days} gün', { days: d }), href: `${self}?days=${d}`, active: d === days })),
    active: __('{days} gün', { days }),
    until: dmy(data.until),
    showRemaining: data.available !== null,
    warning: data.shortOn
      ? data.shortOn <= data.today
        ? __('Eldeki para gecikmiş ödemelerin tamamına yetmiyor.')
        : __('Hepsi gününde ödenirse para {date} günü yetmiyor.', { date: dmy(data.shortOn) })
      : '',
    tiles: [
      ...(data.available === null ? [] : [{ title: __('Kasa ve bankadaki para (TRY)'), value: trMoney(data.available), icon: 'ti ti-wallet' }]),
      { title: __('Bu hafta ödenecek (TRY)'), value: trMoney(sumDecimals(now)), icon: 'ti ti-calendar-due', ...(Number(data.totals.overdue) > 0 ? { color: 'rose', trendLabel: __('{amount} gecikmiş', { amount: trMoney(data.totals.overdue) }) } : {}) },
      { title: __('Gelecek hafta (TRY)'), value: trMoney(data.totals.next), icon: 'ti ti-calendar' },
      { title: __('Ödemesi durdurulan (TRY)'), value: trMoney(data.held), icon: 'ti ti-player-pause' },
    ],
    hidden: data.hidden.map((k) => kinds[k]).join(', '),
    rows: data.rows.map((r) => ({
      kind: kinds[r.kind],
      title: r.title || r.docNo,
      partnerHref: r.kind === 'bill' && r.partnerId ? ctx.url('partners.show', { id: r.partnerId }) : '',
      docNo: r.docNo,
      href: href(r),
      due: dmy(r.dueDate),
      badge: r.holdReason ? { text: __('Durduruldu'), variant: 'neutral' } : buckets[r.bucket],
      amount: `${trMoney(r.amount)} ${r.currencyCode}`,
      local: r.currencyCode === 'TRY' ? '' : `${trMoney(r.amountLocal)} TRY`,
      remaining: r.remaining === null ? '' : trMoney(r.remaining),
      low: !!r.remaining?.startsWith('-'),
      hold: r.holdReason,
      action: action(r),
    })),
    links: { run: `${ctx.url('payment-runs.index')}?dueUntil=${addDays(data.today, 7)}`, planned: ctx.url('planned-payments.index') },
  })
}

// --- Düzenli ödemeler ---------------------------------------------------------------------------

type Values = Record<string, string>
interface Extra {
  failure?: FormFailure
  pay?: { failure?: FormFailure; values: Values }
  saved?: string
}
const KEYS = ['name', 'kind', 'purpose', 'partnerId', 'loanAccountId', 'amount', 'frequency', 'nextDate', 'endDate', 'account', 'note', 'isActive'] as const
const label = (options: ReadonlyArray<{ value: string; label: string }>, value: string) => options.find((o) => o.value === value)?.label ?? value
const plannedUrl = (ctx: HttpRequestContext, name: string, id?: string) => ctx.url(`planned-payments.${name}`, id ? { id } : undefined)

export async function plannedIndex(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [rows, canManage] = await Promise.all([ctx.queries.ask(ListPlannedPayments, {}), ctx.can('finance.planned-payment.manage')])
  const today = localDate(new Date())
  return respond.view('finance::planned-payments/index', {
    canManage,
    rows: rows.map((r) => ({
      name: r.name,
      kind: label(PlannedKindOptions, r.kind),
      about: r.partnerName || r.loanAccountName || purposeLabel(r.purpose),
      frequency: label(PlannedFrequencyOptions, r.frequency),
      due: r.isActive ? dmy(r.dueDate) : '',
      amount: trMoney(r.amount),
      account: r.accountName,
      badge: !r.isActive || !r.dueDate ? { text: __('Kapalı'), variant: 'neutral' } : r.dueDate < today ? { text: __('Gecikti'), variant: 'danger' } : r.dueDate <= addDays(today, 7) ? { text: __('Yaklaşıyor'), variant: 'warning' } : { text: __('Planlı'), variant: 'info' },
      href: plannedUrl(ctx, 'show', r.id),
    })),
    create: PlannedKindOptions.map((o) => ({ text: o.label, href: `${plannedUrl(ctx, 'new')}?kind=${o.value}` })),
    links: { payables: ctx.url('payables.index') },
  })
}

async function plannedForm(ctx: HttpRequestContext, doc: PlannedPaymentDto | undefined, values: Values, extra: Extra = {}, status?: number): Promise<HttpResponse> {
  const kind = values.kind as PlannedKindDto
  const canManage = await ctx.can('finance.planned-payment.manage')
  const [{ accounts }, partners] = await Promise.all([
    ctx.queries.ask(GetTreasuryLookups, {}),
    kind === 'partner' && (await ctx.can('finance.vendor-bill.read')) ? ctx.queries.ask(GetVendorBillLookups, {}).then((l) => l.partners) : [],
  ])
  const local = accounts.filter((a) => a.currencyCode === 'TRY')
  const today = localDate(new Date())
  const open = !!doc?.isActive && !!doc.dueDate
  return respond.view(
    'finance::planned-payments/form',
    {
      doc: doc ?? null,
      kind,
      kindText: label(PlannedKindOptions, kind),
      canManage,
      values,
      saved: extra.saved,
      failure: extra.failure ?? null,
      pay:
        doc && canManage && open && doc.kind !== 'partner'
          ? { failure: extra.pay?.failure ?? null, values: extra.pay?.values ?? { amount: decimalText(doc.amount), interest: '', date: today, account: accountValue(doc) } }
          : null,
      text: doc
        ? {
            due: dmy(doc.dueDate),
            amount: `${trMoney(doc.amount)} TRY`,
            about: doc.partnerName || doc.loanAccountName || purposeLabel(doc.purpose),
            frequency: label(PlannedFrequencyOptions, doc.frequency),
            account: doc.accountName,
          }
        : null,
      badge: !doc ? null : !open ? { text: __('Kapalı'), variant: 'neutral' } : doc.dueDate < today ? { text: __('Gecikti'), variant: 'danger' } : { text: __('Planlı'), variant: 'info' },
      open,
      options: {
        purposes: purposeOptions('out'),
        partners: partners.map((p) => ({ value: p.id, label: p.name, sublabel: p.code })),
        loans: accountOptions(local.filter((a) => a.type === 'loan')).map((o) => ({ ...o, value: o.value.replace('bank:', '') })),
        accounts: accountOptions(local.filter((a) => a.type !== 'loan')),
        frequencies: PlannedFrequencyOptions.map((o) => ({ value: o.value, label: o.label })),
      },
      links: {
        index: plannedUrl(ctx, 'index'),
        bankAccounts: ctx.url('bank-accounts.index'),
        action: doc ? plannedUrl(ctx, 'update', doc.id) : plannedUrl(ctx, 'store'),
        act: (action: string) => (doc ? ctx.url('planned-payments.act', { id: doc.id, action }) : ''),
        bill: doc?.partnerId && (await ctx.can('finance.vendor-bill.create')) ? `${ctx.url('bills.new')}?partner=${doc.partnerId}` : '',
      },
    },
    status
  )
}

const plannedValues = (d: PlannedPaymentDto): Values => ({
  name: d.name,
  kind: d.kind,
  purpose: d.purpose,
  partnerId: d.partnerId ?? '',
  loanAccountId: d.loanAccountId ?? '',
  amount: decimalText(d.amount),
  frequency: d.frequency,
  nextDate: d.nextDate,
  endDate: d.endDate,
  account: accountValue(d),
  note: d.note,
  isActive: d.isActive ? '1' : '',
})
const bodyValues = (ctx: HttpRequestContext): Values => Object.fromEntries(KEYS.map((key) => [key, str(ctx.body[key])]))
/** Boş alanlar gönderilmez; karşı hesap türe göre tek alandır. */
function plannedInput({ account = '', isActive, ...v }: Values, existing: boolean): PlannedPaymentInput {
  return { ...Object.fromEntries(Object.entries(v).filter(([, x]) => x !== '')), ...accountInput(account), ...(existing ? { isActive: isActive === '1' } : {}) } as unknown as PlannedPaymentInput
}

/** Vergi takvimi gibi sayfalar tutarı, günü ve adı bağlantıyla verir; kullanıcı görüp kaydeder. */
export const plannedNew = (ctx: HttpRequestContext) => {
  const given = (key: string, test: RegExp) => (test.test(str(ctx.query[key])) ? str(ctx.query[key]) : '')
  return plannedForm(ctx, undefined, {
    kind: PlannedKindOptions.find((o) => o.value === ctx.query.kind)?.value ?? 'entry',
    frequency: PlannedFrequencyOptions.find((o) => o.value === ctx.query.frequency)?.value ?? 'monthly',
    nextDate: given('nextDate', /^\d{4}-\d{2}-\d{2}$/) || localDate(new Date()),
    name: str(ctx.query.name).slice(0, 120),
    purpose: purposeOptions('out').find((o) => o.value === ctx.query.purpose)?.value ?? '',
    amount: given('amount', /^\d{1,12}(?:\.\d{1,2})?$/) && decimalText(str(ctx.query.amount)),
  })
}

export async function plannedStore(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = bodyValues(ctx)
  try {
    const doc = await ctx.commands.dispatch(CreatePlannedPayment, plannedInput(v, false))
    return respond.redirect(`${plannedUrl(ctx, 'show', doc.id)}?saved=created`)
  } catch (error) {
    return plannedForm(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

const saved = (): Record<string, string> => ({
  created: __('Düzenli ödeme kaydedildi. Günü gelince ödeneceklerde ve nakit akışta görünür.'),
  saved: __('Düzenli ödeme kaydedildi.'),
  paid: __('Ödeme fişi kesinleşti; plan sonraki döneme geçti.'),
  skipped: __('Bu dönem geçildi; plan sonraki döneme geçti.'),
})
export async function plannedShow(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetPlannedPayment, { id: ctx.params.id! })
  return plannedForm(ctx, doc, plannedValues(doc), { saved: saved()[str(ctx.query.saved)] ?? '' })
}

export async function plannedUpdate(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetPlannedPayment, { id: ctx.params.id! })
  const v = { ...bodyValues(ctx), kind: doc.kind }
  try {
    await ctx.commands.dispatch(UpdatePlannedPayment, { ...plannedInput(v, true), id: doc.id, version: Number(ctx.body.version) })
    return respond.redirect(`${plannedUrl(ctx, 'show', doc.id)}?saved=saved`)
  } catch (error) {
    return plannedForm(ctx, doc, v, { failure: formFailure(error) }, 422)
  }
}

/** Öde, bu dönemi geç, sil. */
export async function plannedAct(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetPlannedPayment, { id: ctx.params.id! })
  const ref = { id: doc.id, version: Number(ctx.body.version) || doc.version }
  const show = plannedUrl(ctx, 'show', doc.id)
  if (ctx.params.action === 'pay') {
    const values = { amount: str(ctx.body.amount), interest: str(ctx.body.interest), date: str(ctx.body.date), account: str(ctx.body.account) }
    try {
      await ctx.commands.dispatch(PayPlannedPayment, { ...ref, amount: values.amount, ...(values.interest ? { interest: values.interest } : {}), ...(values.date ? { date: values.date } : {}), ...accountInput(values.account) })
      return respond.redirect(`${show}?saved=paid`)
    } catch (error) {
      return plannedForm(ctx, doc, plannedValues(doc), { pay: { failure: formFailure(error), values } }, 422)
    }
  }
  try {
    if (ctx.params.action === 'skip') {
      await ctx.commands.dispatch(SkipPlannedPayment, ref)
      return respond.redirect(`${show}?saved=skipped`)
    }
    if (ctx.params.action === 'delete') {
      await ctx.commands.dispatch(DeletePlannedPayment, { id: doc.id })
      return respond.redirect(plannedUrl(ctx, 'index'))
    }
    return respond.redirect(show)
  } catch (error) {
    return plannedForm(ctx, doc, plannedValues(doc), { failure: formFailure(error) }, 422)
  }
}
