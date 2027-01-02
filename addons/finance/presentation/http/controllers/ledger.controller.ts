/** Cari hesaplar (Modül Kitapçığı finance, "Ekranlar ve menü · Cari"): bakiye listesi, cari ekstre ve yaşlandırma. */
import { __, translated } from '@atlas/kernel'
import { gridPage, localDate, respond, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  AddCollectionNote,
  CollectionChannelOptions,
  CollectionResultOptions,
  GetAgingReport,
  GetOpenItems,
  GetOpenItemsPdf,
  GetPartnerAccount,
  GetPartnerStatement,
  GetReminderDraft,
  ListPartnerBalances,
  ListSettlements,
  ReconcileEntries,
  ReconcilePartner,
  SendPaymentReminder,
  UndoReconciliation,
  type AgingAmountsDto,
  type CollectionChannelDto,
  type CollectionResultDto,
  type OpenItemDto,
} from '../../../contracts/index.ts'
import { dmy, formFailure, str, trMoney, type FormFailure } from '../form-errors.ts'
import { invoiceHref, settlementRows } from '../settlements.ts'
import { COLLECTION_STATE, channelText, noteText, partnerTodos } from '../signals.ts'

const DOC: Record<string, string> = translated({
  invoice: 'Fatura',
  invoice_cancel: 'Fatura iptali',
  payment: 'Tahsilat / ödeme',
  payment_cancel: 'Ödeme iptali',
  instrument: 'Çek / senet',
  instrument_return: 'Çek / senet iadesi, karşılıksız',
  instrument_cancel: 'Çek / senet bordrosu iptali',
  opening: 'Açılış',
  fx_difference: 'Kur farkı',
  fx_difference_cancel: 'Kur farkı iptali',
})
const docText = (i: OpenItemDto) =>
  i.invoiceType === 'sale_return' || i.invoiceType === 'purchase_return'
    ? __('İade faturası')
    : (DOC[i.docType] ?? i.docType)
const side = (v: string) => (Number(v) > 0 ? 'B' : Number(v) < 0 ? 'A' : '')
const abs = (v: string) => (v.startsWith('-') ? v.slice(1) : v)

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const rows = await ctx.queries.ask(ListPartnerBalances, {})
  return respond.view('finance::partners/index', {
    ...gridPage(
      ctx.query,
      rows.map((r) => ({
        ...r,
        debitText: trMoney(r.debit),
        creditText: trMoney(r.credit),
        balanceText: `${trMoney(abs(r.balance))} ${side(r.balance)}`.trim(),
        overdueText: Number(r.overdue) > 0 ? trMoney(r.overdue) : '–',
        last: dmy(r.lastDate),
        href: ctx.url('partners.show', { id: r.partnerId }),
      })),
      [
        { value: 'partnerName', label: __('Cari') },
        { value: 'partnerCode', label: __('Cari kodu') },
      ]
    ),
    links: { export: ctx.url('partners.export') },
  })
}

const csv = (name: string, header: string[], rows: string[][]): HttpResponse => ({
  kind: 'download',
  filename: `${name}-${localDate(new Date())}.csv`,
  contentType: 'text/csv; charset=utf-8',
  body: toCsv(header, rows),
})

export async function exportList(ctx: HttpRequestContext): Promise<HttpResponse> {
  const rows = await ctx.queries.ask(ListPartnerBalances, {})
  return csv(
    'cari-hesaplar',
    [__('Cari kodu'), __('Cari'), __('Borç'), __('Alacak'), __('Bakiye'), __('Vadesi geçen'), __('Son hareket')],
    rows.map((r) => [r.partnerCode, r.partnerName, r.debit, r.credit, r.balance, r.overdue, r.lastDate])
  )
}

const DATE = /^\d{4}-\d{2}-\d{2}$/
const dateOf = (v: unknown) => (DATE.test(str(v)) ? str(v) : '')

// --- Yaşlandırma --------------------------------------------------------------------------------

const AGING: ReadonlyArray<{ key: keyof AgingAmountsDto; label: string }> = translated([
  { key: 'notDue', label: 'Vadesi gelmemiş' },
  { key: 'd30', label: '1–30 gün' },
  { key: 'd60', label: '31–60 gün' },
  { key: 'd90', label: '61–90 gün' },
  { key: 'over90', label: '90+ gün' },
  { key: 'total', label: 'Açık fatura' },
  { key: 'unapplied', label: 'Düşülecek' },
  { key: 'net', label: 'Net' },
])

function agingFilter(ctx: HttpRequestContext) {
  const side = ctx.query.side === 'payable' ? ('payable' as const) : ('receivable' as const)
  const asOf = dateOf(ctx.query.asOf)
  return { side, ...(asOf ? { asOf } : {}) }
}

export async function aging(ctx: HttpRequestContext): Promise<HttpResponse> {
  const filter = agingFilter(ctx)
  const report = await ctx.queries.ask(GetAgingReport, filter)
  const self = ctx.url('aging.index')
  const query = (side: string) => `?side=${side}${filter.asOf ? `&asOf=${filter.asOf}` : ''}`
  const cells = (a: AgingAmountsDto) =>
    AGING.map(({ key }) => ({
      text: Number(a[key]) ? trMoney(a[key]) : '–',
      strong: key === 'net',
      late: key === 'over90' && Number(a[key]) > 0,
    }))
  return respond.view('finance::partners/aging', {
    side: report.side,
    asOf: report.asOf,
    asOfText: dmy(report.asOf),
    title: report.side === 'receivable' ? __('Alacak yaşlandırma') : __('Borç yaşlandırma'),
    tabs: [
      { label: __('Alacaklar'), href: `${self}${query('receivable')}`, active: report.side === 'receivable' },
      { label: __('Borçlar'), href: `${self}${query('payable')}`, active: report.side === 'payable' },
    ],
    columns: AGING.map((c) => c.label),
    tiles: AGING.slice(0, 5).map((c) => ({
      title: c.label,
      value: trMoney(report.totals[c.key]),
      icon: 'ti ti-calendar-stats',
      alert: c.key === 'over90' && Number(report.totals.over90) > 0,
    })),
    rows: report.rows.map((r) => ({
      partner: r.partnerName || r.partnerId,
      code: r.partnerCode,
      oldest: r.oldestDays,
      href: `${ctx.url('partners.show', { id: r.partnerId })}#open-items`,
      cells: cells(r),
    })),
    totals: cells(report.totals),
    links: { self, export: `${ctx.url('aging.export')}${query(report.side)}` },
  })
}

export async function agingExport(ctx: HttpRequestContext): Promise<HttpResponse> {
  const report = await ctx.queries.ask(GetAgingReport, agingFilter(ctx))
  return csv(
    `${report.side === 'receivable' ? 'alacak' : 'borc'}-yaslandirma-${report.asOf}`,
    [__('Cari kodu'), __('Cari'), ...AGING.map((c) => c.label), __('En eski gecikme (gün)')],
    report.rows.map((r) => [r.partnerCode, r.partnerName, ...AGING.map((c) => r[c.key]), String(r.oldestDays)])
  )
}

// --- Cari ekstre --------------------------------------------------------------------------------

function statementFilter(ctx: HttpRequestContext) {
  const [from, to] = [dateOf(ctx.query.from), dateOf(ctx.query.to)]
  const currencyCode = /^[A-Z]{3}$/.test(str(ctx.query.currency)) ? str(ctx.query.currency) : ''
  return {
    partnerId: ctx.params.id!,
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(currencyCode ? { currencyCode } : {}),
  }
}

export async function statementExport(ctx: HttpRequestContext): Promise<HttpResponse> {
  const s = await ctx.queries.ask(GetPartnerStatement, statementFilter(ctx))
  const edge = (label: string, date: string, balance: string) => [date, label, '', '', '', '', '', '', '', balance]
  return csv(
    `cari-ekstre-${s.partnerCode || s.partnerId}`,
    [
      __('Tarih'),
      __('Belge türü'),
      __('Belge no'),
      __('Açıklama'),
      __('Vade'),
      __('Borç ({currencyCode})', { currencyCode: s.currencyCode }),
      __('Alacak ({currencyCode})', { currencyCode: s.currencyCode }),
      __('Belge para birimi'),
      __('Belge tutarı'),
      __('Bakiye ({currencyCode})', { currencyCode: s.currencyCode }),
    ],
    [
      edge(__('Açılış'), s.from, s.opening),
      ...s.entries.map((e) => [
        e.date,
        DOC[e.docType] ?? e.docType,
        e.docNo,
        e.description,
        e.dueDate,
        e.debit,
        e.credit,
        e.currencyCode,
        e.amountCurrency,
        e.balance,
      ]),
      edge(__('Kapanış'), s.to, s.closing),
    ]
  )
}

const SAVED: Record<string, string> = translated({
  settled: 'Açık tahsilat ve ödemeler faturalara dağıtıldı.',
  none: 'Dağıtılacak tahsilat/ödeme ya da karşılığında açık fatura yok.',
  matched: 'Seçilen hareketler kapatıldı.',
  undo: 'Kapatma geri alındı.',
  note: 'Görüşme yazıldı.',
  reminder: 'Hatırlatma e-postası sıraya alındı; açık fatura listesi eklendi.',
})

export const show = (ctx: HttpRequestContext) => page(ctx, {})

async function page(
  ctx: HttpRequestContext,
  extra: {
    failure?: FormFailure
    values?: Record<string, string>
    note?: { failure: FormFailure; values: Record<string, string> }
    email?: { failure: FormFailure; values: Record<string, string> }
  },
  status?: number
): Promise<HttpResponse> {
  const filter = statementFilter(ctx)
  const { partnerId, from = '', to = '', currencyCode = '' } = filter
  const [s, open, settlements, canSettle, a, canNote, canPay] = await Promise.all([
    ctx.queries.ask(GetPartnerStatement, filter),
    ctx.queries.ask(GetOpenItems, { partnerId }),
    ctx.queries.ask(ListSettlements, { partnerId }),
    ctx.can('finance.payment.post'),
    ctx.queries.ask(GetPartnerAccount, { id: partnerId }),
    ctx.can('finance.collection.manage'),
    ctx.can('finance.payment.create'),
  ])
  const owes = Number(a.receivable.total) > 0
  const draft = canNote && owes ? await ctx.queries.ask(GetReminderDraft, { partnerId }) : null
  const { note, email, ...shared } = extra
  const late = Number(a.receivable.overdue) > 0
  const limit = a.creditLimit && Number(a.creditLimit) > 0 ? `${trMoney(a.creditLimit)} ${a.creditLimitCurrency ?? 'TRY'}` : ''
  /** Açık kalemin yönü: borç tahsil edilir, alacak ödenir. */
  const payHref = (i: OpenItemDto) =>
    canPay && i.docType === 'invoice' ? `${ctx.url(i.side === 'debit' ? 'receipts.new' : 'payments.new')}?invoice=${i.docId}&side=${i.invoiceType?.startsWith('sale') ? 'sales' : 'purchase'}` : ''
  // Elle kapatma hareket bazındadır; faturanın taksitleri tek seçenekte toplanır.
  const entryOptions = (wanted: 'debit' | 'credit') =>
    [...new Map(open.filter((i) => i.side === wanted).map((i) => [i.entryId, i])).values()].map((i) => ({
      value: i.entryId,
      label: `${i.docNo} · ${i.currencyCode}`,
      sublabel: `${docText(i)} · ${dmy(i.date)}`,
    }))
  const saved = SAVED[str(ctx.query.saved)]
  return respond.view(
    'finance::partners/show',
    {
      s,
      ...(saved ? { saved } : {}),
      ...shared,
      values: extra.values ?? {},
      canSettle,
      a: {
        name: a.name,
        code: a.code,
        phone: a.phone,
        email: a.email,
        contact: a.contactName,
        salesRep: a.salesRepName,
        badge: a.state ? COLLECTION_STATE[a.state] : a.riskStatus === 'blocked' ? { text: __('Bloke'), variant: 'danger' } : null,
        role: [a.isCustomer ? __('Müşteri') : '', a.isSupplier ? __('Tedarikçi') : ''].filter(Boolean).join(', '),
        balance: `${trMoney(abs(a.balance))} TRY`,
        balanceSide: Number(a.balance) > 0 ? __('Bize borçlu') : Number(a.balance) < 0 ? __('Biz borçluyuz') : __('Bakiye kapalı'),
        averageDelay: a.averageDelay === null ? '' : a.averageDelay > 0 ? __('Vadeden {days} gün sonra öder', { days: a.averageDelay }) : a.averageDelay < 0 ? __('Vadeden {days} gün önce öder', { days: -a.averageDelay }) : __('Vadesinde öder'),
        lastReceipt: a.lastReceipt ? `${dmy(a.lastReceipt.date)} · ${trMoney(a.lastReceipt.amount)} TRY` : '',
        cheques: Number(a.cheques) > 0 ? `${trMoney(a.cheques)} TRY` : '',
        limit,
        exposure: `${trMoney(a.exposure)} TRY`,
      },
      tiles: [
        ...(a.isCustomer || owes
          ? [
              { title: __('Açık alacağımız (TRY)'), value: trMoney(a.receivable.total), icon: 'ti ti-arrow-down' },
              { title: __('Vadesi geçen alacak (TRY)'), value: trMoney(a.receivable.overdue), icon: 'ti ti-alert-triangle', ...(late ? { color: 'rose', trendLabel: __('en eskisi {days} gün', { days: a.receivable.oldestDays }) } : {}) },
            ]
          : []),
        ...(a.isSupplier || Number(a.payable.total) > 0
          ? [
              { title: __('Açık borcumuz (TRY)'), value: trMoney(a.payable.total), icon: 'ti ti-arrow-up' },
              { title: __('Vadesi geçen borcumuz (TRY)'), value: trMoney(a.payable.overdue), icon: 'ti ti-calendar-due', ...(Number(a.payable.overdue) > 0 ? { color: 'amber', trendLabel: __('en eskisi {days} gün', { days: a.payable.oldestDays }) } : {}) },
            ]
          : []),
      ],
      todos: partnerTodos(ctx, a, { note: canNote, settle: canSettle, pay: canPay }),
      collection:
        a.notes.length || (canNote && (owes || a.isCustomer))
          ? {
              canNote,
              open: late || !!note,
              failure: note?.failure ?? null,
              values: note?.values ?? { channel: 'call', result: '', promiseAmount: '', contactName: a.contactName },
              overdue: trMoney(a.receivable.overdue),
              channels: CollectionChannelOptions.map((o) => ({ value: o.value, label: o.label })),
              results: CollectionResultOptions.filter((o) => o.value !== 'reminded').map((o) => ({ value: o.value, label: o.label })),
              notes: a.notes.map((n) => ({
                date: dmy(n.date),
                result: noteText(n),
                kept: n.promiseKept === null ? null : n.promiseKept ? { text: __('Tutuldu'), variant: 'success' } : n.promiseDate < localDate(new Date()) ? { text: __('Tutulmadı'), variant: 'danger' } : { text: __('Bekleniyor'), variant: 'info' },
                who: [channelText(n), n.contactName].filter(Boolean).join(' · '),
                note: n.note,
                next: dmy(n.followUpOn),
                user: n.userName,
              })),
            }
          : null,
      email: draft ? { ...draft, ...email?.values, failure: email?.failure ?? null, open: !!email } : null,
      openItems: open.map((i) => ({
        docText: docText(i),
        no: i.docNo,
        href: i.docType === 'invoice' ? invoiceHref(i.docId, i.invoiceType) : '',
        pay: payHref(i),
        payText: i.side === 'debit' ? __('Tahsilat al') : __('Ödeme yap'),
        late: i.docType !== 'payment' && !!i.dueDate && i.dueDate < localDate(new Date()),
        due: i.docType === 'payment' ? '–' : dmy(i.dueDate),
        debit: i.side === 'debit' ? `${trMoney(i.residual)} ${i.currencyCode}` : '',
        credit: i.side === 'credit' ? `${trMoney(i.residual)} ${i.currencyCode}` : '',
      })),
      debitOptions: entryOptions('debit'),
      creditOptions: entryOptions('credit'),
      settlements: settlementRows(settlements),
      from,
      to,
      currency: currencyCode,
      currencyOptions: s.currencies.map((c) => ({ value: c.currencyCode, label: c.currencyCode })),
      // Yalnızca yerel parayla çalışan caride para birimi tablosu tekrar olur.
      currencies: s.currencies.some((c) => c.currencyCode !== 'TRY')
        ? s.currencies.map((c) => ({
            code: c.currencyCode,
            opening: `${trMoney(abs(c.opening))} ${side(c.opening)}`.trim(),
            debit: trMoney(c.debit),
            credit: trMoney(c.credit),
            closing: `${trMoney(abs(c.closing))} ${side(c.closing)}`.trim(),
          }))
        : [],
      text: {
        opening: `${trMoney(abs(s.opening))} ${side(s.opening)}`.trim(),
        closing: `${trMoney(abs(s.closing))} ${side(s.closing)}`.trim(),
        debit: trMoney(s.debitTotal),
        credit: trMoney(s.creditTotal),
        period: `${from ? dmy(from) : __('Başlangıç')} – ${dmy(s.to)}`,
      },
      hasFx: s.entries.some((e) => e.currencyCode !== s.currencyCode),
      entries: s.entries.map((e) => ({
        ...e,
        dateText: dmy(e.date),
        dueText: dmy(e.dueDate),
        docText: DOC[e.docType] ?? e.docType,
        debitText: Number(e.debit) ? trMoney(e.debit) : '',
        creditText: Number(e.credit) ? trMoney(e.credit) : '',
        fx: e.currencyCode === s.currencyCode ? '' : `${trMoney(e.amountCurrency)} ${e.currencyCode}`,
        balanceText: `${trMoney(abs(e.balance))} ${side(e.balance)}`.trim(),
      })),
      links: {
        index: ctx.url('partners.index'),
        self: ctx.url('partners.show', { id: s.partnerId }),
        export: `${ctx.url('partners.statement-export', { id: s.partnerId })}?${new URLSearchParams({ from, to, currency: currencyCode })}`,
        receipt: canPay && (a.isCustomer || owes) ? `${ctx.url('receipts.new')}?partner=${s.partnerId}` : '',
        payment: canPay && (a.isSupplier || Number(a.payable.total) > 0) ? `${ctx.url('payments.new')}?partner=${s.partnerId}` : '',
        pdf: owes ? ctx.url('partners.open-items-pdf', { id: s.partnerId }) : '',
        note: ctx.url('partners.note', { id: s.partnerId }),
        reminder: ctx.url('partners.reminder', { id: s.partnerId }),
        settle: ctx.url('partners.settle', { id: s.partnerId }),
        match: ctx.url('partners.match', { id: s.partnerId }),
        undo: (settlementId: string) => ctx.url('partners.undo', { id: s.partnerId, settlementId }),
      },
    },
    status
  )
}

const back = (ctx: HttpRequestContext, saved: string) =>
  respond.redirect(`${ctx.url('partners.show', { id: ctx.params.id! })}?saved=${saved}#open-items`)

export async function openItemsPdf(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { filename, data } = await ctx.queries.ask(GetOpenItemsPdf, { partnerId: ctx.params.id! })
  return { kind: 'download', filename, contentType: 'application/pdf', body: data }
}

/** Görüşmeyi yazar; söz alanları yalnızca söz verildiyse gönderilir. */
export async function addNote(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = Object.fromEntries(['channel', 'result', 'promiseDate', 'promiseAmount', 'followUpOn', 'contactName', 'note'].map((key) => [key, str(ctx.body[key])]))
  try {
    await ctx.commands.dispatch(AddCollectionNote, {
      ...Object.fromEntries(Object.entries(values).filter(([, v]) => v !== '')),
      partnerId: ctx.params.id!,
      channel: values.channel as CollectionChannelDto,
      result: values.result as CollectionResultDto,
    })
    return respond.redirect(`${ctx.url('partners.show', { id: ctx.params.id! })}?saved=note`)
  } catch (error) {
    return page(ctx, { note: { failure: formFailure(error), values } }, 422)
  }
}

export async function sendReminder(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = { recipient: str(ctx.body.recipient), subject: str(ctx.body.subject), body: str(ctx.body.body) }
  try {
    await ctx.commands.dispatch(SendPaymentReminder, { partnerId: ctx.params.id!, ...values })
    return respond.redirect(`${ctx.url('partners.show', { id: ctx.params.id! })}?saved=reminder`)
  } catch (error) {
    return page(ctx, { email: { failure: formFailure(error), values } }, 422)
  }
}

/** Açık tahsilat ve ödemeleri faturalara FIFO ile dağıtır. */
export async function settle(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    const { matched } = await ctx.commands.dispatch(ReconcilePartner, { partnerId: ctx.params.id! })
    return back(ctx, matched ? 'settled' : 'none')
  } catch (error) {
    return page(ctx, { failure: formFailure(error) }, 422)
  }
}

/** İki hareketi elle kapatır (avans iadesi, mahsup). */
export async function match(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = {
    debitEntryId: str(ctx.body.debitEntryId),
    creditEntryId: str(ctx.body.creditEntryId),
    amount: str(ctx.body.amount),
  }
  try {
    await ctx.commands.dispatch(ReconcileEntries, values)
    return back(ctx, 'matched')
  } catch (error) {
    return page(ctx, { failure: formFailure(error), values }, 422)
  }
}

export async function undo(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(UndoReconciliation, { id: ctx.params.settlementId! })
    return back(ctx, 'undo')
  } catch (error) {
    return page(ctx, { failure: formFailure(error) }, 422)
  }
}
