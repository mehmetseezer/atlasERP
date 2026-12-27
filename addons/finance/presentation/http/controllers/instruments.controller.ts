/**
 * Çek/senet ekranları (Modül Kitapçığı finance, "Ekranlar ve menü · Çek/senet"): alınan ve verilen evrak
 * listeleri, evrak kaydı, bordrolar ve vade raporu.
 */
import { __, translated, decimalText } from '@atlas/kernel'
import { localDate, pageGrid, pageRequest, respond, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CancelInstrumentSlip,
  CreateInstrumentSlip,
  DeleteInstrumentSlip,
  ExportInstruments,
  GetInstrument,
  GetInstrumentMaturity,
  GetInstrumentSlip,
  GetTreasuryLookups,
  ListInstrumentPartners,
  PageInstrumentSlips,
  PageInstruments,
  PostInstrumentSlip,
  RemoveSlipInstrument,
  SaveSlipInstrument,
  SetSlipInstruments,
  UpdateInstrumentSlip,
  type InstrumentDirectionDto,
  type InstrumentDto,
  type InstrumentKindDto,
  type InstrumentSlipDetailDto,
  type InstrumentSlipInput,
  type InstrumentSlipTypeDto,
  type InstrumentStateDto,
} from '../../../contracts/index.ts'
import { STATUS, accountInput, accountOptions, accountValue } from '../accounts.ts'
import { dmy, formFailure, str, trMoney, type FormFailure } from '../form-errors.ts'
import {
  INSTRUMENT_STATE,
  KIND,
  OPERATIONS,
  WITH_BANK,
  WITH_MONEY,
  WITH_PARTNER,
  instrumentHref,
  operationOf,
} from '../instruments.ts'
import { settlementRows } from '../settlements.ts'

type Values = Record<string, string>
const pick = (ctx: HttpRequestContext, keys: readonly string[]): Values =>
  Object.fromEntries(keys.map((key) => [key, str(ctx.body[key]).trim()]))
const amountOf = (i: { amount: string; currencyCode: string }) => `${trMoney(i.amount)} ${i.currencyCode}`

// --- Evrak --------------------------------------------------------------------------------------

const LISTS = translated({
  received: {
    route: 'instruments',
    title: 'Portföy (alınan çek ve senetler)',
    file: 'alinan-cek-senet',
    entry: { text: 'Yeni giriş bordrosu', op: 'received:receive' },
    states: ['portfolio', 'bank_collection', 'bank_guarantee', 'endorsed', 'paid', 'bounced', 'returned'],
  },
  issued: {
    route: 'issued-instruments',
    title: 'Verilen çek ve senetler',
    file: 'verilen-cek-senet',
    entry: { text: 'Yeni veriş bordrosu', op: 'issued:issue' },
    states: ['issued', 'paid', 'bounced', 'returned'],
  },
} as const satisfies Record<InstrumentDirectionDto, { states: readonly InstrumentStateDto[]; [key: string]: unknown }>)

const FIELDS = translated([
  { value: 'serialNo', label: 'Seri no' },
  { value: 'drawer', label: 'Keşideci' },
  { value: 'partner', label: 'Cari' },
  { value: 'partnerCode', label: 'Cari kodu' },
])

export function instrumentController(direction: InstrumentDirectionDto) {
  const k = LISTS[direction]
  const states: readonly string[] = k.states
  const url = (ctx: HttpRequestContext, name: string, params?: Record<string, string>) =>
    ctx.url(`${k.route}.${name}`, params)
  const filterOf = (ctx: HttpRequestContext) => {
    const state = str(ctx.query.state)
    if (ctx.query.overdue === '1') return { direction, overdue: true }
    return { direction, ...(states.includes(state) ? { state: state as InstrumentStateDto } : {}) }
  }

  async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
    const filter: { direction: InstrumentDirectionDto; state?: InstrumentStateDto; overdue?: boolean } = filterOf(ctx)
    const grid = pageRequest(ctx.query, FIELDS)
    const [page, canManage] = await Promise.all([
      ctx.queries.ask(PageInstruments, { ...filter, grid }),
      ctx.can('finance.instrument.manage'),
    ])
    const all = url(ctx, 'index')
    const query = filter.overdue ? '?overdue=1' : filter.state ? `?state=${filter.state}` : ''
    const views = [
      { label: __('Tümü'), href: all, active: !query },
      ...k.states.map((s) => ({
        label: INSTRUMENT_STATE[s].text,
        href: `${all}?state=${s}`,
        active: filter.state === s,
      })),
      { label: __('Vadesi geçen'), href: `${all}?overdue=1`, active: !!filter.overdue },
    ]
    return respond.view('finance::instruments/index', {
      title: k.title,
      received: direction === 'received',
      canManage,
      entryText: k.entry.text,
      views,
      active: views.find((x) => x.active)!.label,
      filtered: !!query,
      ...pageGrid(grid, page, FIELDS, (i) => ({
        id: i.id,
        serialNo: i.serialNo,
        kind: KIND[i.kind],
        due: dmy(i.dueDate),
        partner: i.partnerName || i.partnerId,
        partnerCode: i.partnerCode,
        drawer: i.drawerName,
        bank: i.bankName || i.bankAccountName,
        place: i.endorsedToName || i.bankAccountName,
        amount: amountOf(i),
        badge: INSTRUMENT_STATE[i.state],
      })),
      links: {
        entry: `${ctx.url('instrument-slips.new')}?op=${k.entry.op}`,
        all,
        export: `${url(ctx, 'export')}${query}`,
        show: (id: string) => url(ctx, 'show', { id }),
      },
    })
  }

  async function exportList(ctx: HttpRequestContext): Promise<HttpResponse> {
    const data = await ctx.queries.ask(ExportInstruments, filterOf(ctx))
    return {
      kind: 'download',
      filename: `${k.file}-${localDate(new Date())}.csv`,
      contentType: 'text/csv; charset=utf-8',
      body: toCsv(
        data.columns.map((c) => c.label),
        data.rows.map((r) => data.columns.map((c) => r[c.key] ?? ''))
      ),
    }
  }

  async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
    const [doc, canManage] = await Promise.all([
      ctx.queries.ask(GetInstrument, { id: ctx.params.id! }),
      ctx.can('finance.instrument.manage'),
    ])
    if (doc.direction !== direction) return respond.redirect(instrumentHref(doc))
    const next = ctx.url('instrument-slips.new')
    return respond.view('finance::instruments/show', {
      title: k.title,
      received: direction === 'received',
      doc,
      badge: INSTRUMENT_STATE[doc.state],
      text: {
        kind: KIND[doc.kind],
        due: dmy(doc.dueDate),
        amount: amountOf(doc),
        local: doc.currencyCode === 'TRY' ? '' : `${trMoney(doc.amountLocal)} TRY (kur ${decimalText(doc.rate)})`,
      },
      actions: canManage
        ? doc.nextSlips.map((type) => ({
            text: operationOf({ direction, type }).short,
            href: `${next}?${new URLSearchParams({ op: `${direction}:${type}`, kind: doc.kind, instrument: doc.id })}`,
          }))
        : [],
      moves: doc.moves.map((m) => ({
        date: dmy(m.date),
        from: m.fromState === 'draft' ? '–' : INSTRUMENT_STATE[m.fromState].text,
        to: INSTRUMENT_STATE[m.toState].text,
        slipNo: m.slipNo,
        href: ctx.url('instrument-slips.show', { id: m.slipId }),
        partner: m.partnerName || '–',
        account: m.accountName || '–',
        cancelled: m.cancelled,
      })),
      links: { index: url(ctx, 'index'), partner: `/finance/partners/${doc.partnerId}` },
    })
  }
  return { index, exportList, show }
}

// --- Bordro -------------------------------------------------------------------------------------

const slipUrl = (ctx: HttpRequestContext, name: string, params?: Record<string, string>) =>
  ctx.url(`instrument-slips.${name}`, params)
const SLIP_FIELDS = translated([
  { value: 'number', label: 'Numara' },
  { value: 'partner', label: 'Cari' },
  { value: 'partnerCode', label: 'Cari kodu' },
  { value: 'account', label: 'Kasa / banka' },
])

export async function slips(ctx: HttpRequestContext): Promise<HttpResponse> {
  const direction = ['received', 'issued'].includes(str(ctx.query.direction))
    ? (str(ctx.query.direction) as InstrumentDirectionDto)
    : undefined
  const status = STATUS[str(ctx.query.status)] ? (str(ctx.query.status) as 'draft') : undefined
  const grid = pageRequest(ctx.query, SLIP_FIELDS)
  const [page, canManage] = await Promise.all([
    ctx.queries.ask(PageInstrumentSlips, {
      ...(direction ? { direction } : {}),
      ...(status ? { status } : {}),
      grid,
    }),
    ctx.can('finance.instrument.manage'),
  ])
  const all = slipUrl(ctx, 'index')
  const views = [
    { label: __('Tümü'), href: all, active: !direction && !status },
    { label: __('Alınan'), href: `${all}?direction=received`, active: direction === 'received' },
    { label: __('Verilen'), href: `${all}?direction=issued`, active: direction === 'issued' },
    ...Object.entries(STATUS).map(([value, s]) => ({
      label: s.text,
      href: `${all}?status=${value}`,
      active: !direction && status === value,
    })),
  ]
  return respond.view('finance::instrument-slips/index', {
    canManage,
    views,
    active: views.find((x) => x.active)!.label,
    filtered: !!direction || !!status,
    ...pageGrid(grid, page, SLIP_FIELDS, (s) => ({
      id: s.id,
      number: s.number || __('Taslak'),
      operation: operationOf(s).label,
      kind: KIND[s.kind],
      date: dmy(s.date),
      partner: s.partnerName || '–',
      account: s.accountName || '–',
      count: String(s.count),
      total: `${trMoney(s.total)} ${s.currencyCode}`,
      badge: STATUS[s.status],
    })),
    links: { create: slipUrl(ctx, 'new'), all, show: (id: string) => slipUrl(ctx, 'show', { id }) },
  })
}

const HEADER = ['op', 'kind', 'date', 'partnerId', 'bank', 'account', 'currencyCode', 'notes'] as const
const LINE = [
  'serialNo',
  'dueDate',
  'amount',
  'drawerName',
  'drawerTaxNo',
  'bankId',
  'branch',
  'accountNo',
  'issuePlace',
  'qrData',
  'notes',
] as const
const PICK = /^pick_([0-9A-Za-z_-]{1,64})$/
const picked = (ctx: HttpRequestContext) => Object.keys(ctx.body).flatMap((key) => PICK.exec(key)?.[1] ?? [])

const slipValues = (s: InstrumentSlipDetailDto): Values => ({
  op: `${s.direction}:${s.type}`,
  kind: s.kind,
  date: s.date,
  partnerId: s.partnerId ?? '',
  bank: accountValue(s),
  account: accountValue(s),
  currencyCode: s.currencyCode,
  notes: s.notes,
})
/** Yalnızca işlemin istediği alanlar gönderilir; formdaki öbür alanlar gizlidir. */
function slipInput(v: Values): InstrumentSlipInput {
  const op = v.op ?? ''
  const account = WITH_MONEY.includes(op)
    ? v.account
    : WITH_BANK.includes(op) && !(op === 'issued:issue' && v.kind === 'note')
      ? v.bank
      : ''
  return {
    ...(v.date ? { date: v.date } : {}),
    ...(WITH_PARTNER.includes(op) && v.partnerId ? { partnerId: v.partnerId } : {}),
    ...accountInput(account ?? ''),
    ...(v.currencyCode ? { currencyCode: v.currencyCode } : {}),
    notes: v.notes ?? '',
  }
}

type Extra = {
  failure?: FormFailure
  saved?: string
  /** Eklenen ya da düzenlenen evrakın formu */
  line?: { id: string; values: Values; failure?: FormFailure }
  preset?: InstrumentDto
}

async function slipForm(
  ctx: HttpRequestContext,
  doc: InstrumentSlipDetailDto | undefined,
  values: Values,
  extra: Extra,
  status?: number
): Promise<HttpResponse> {
  const [lookups, partners, canManage] = await Promise.all([
    ctx.queries.ask(GetTreasuryLookups, {}),
    ctx.queries.ask(ListInstrumentPartners, {}),
    ctx.can('finance.instrument.manage'),
  ])
  const editable = canManage && (!doc || doc.status === 'draft')
  const op = values.op ?? ''
  const entry = op === 'received:receive' || op === 'issued:issue'
  const row = (i: InstrumentDto) => ({
    id: i.id,
    serialNo: i.serialNo,
    href: i.state === 'draft' ? '' : instrumentHref(i),
    due: dmy(i.dueDate),
    drawer: i.drawerName || '–',
    partner: i.partnerName,
    bank: i.bankName || '–',
    amount: amountOf(i),
    state: INSTRUMENT_STATE[i.state].text,
  })
  const chosen = new Set(doc?.instruments.map((i) => i.id))
  const usable = (type: string) => type === 'cash' || type === 'current'
  return respond.view(
    'finance::instrument-slips/form',
    {
      doc: doc ?? null,
      values,
      editable,
      entry,
      received: op.startsWith('received:'),
      canPost: !!doc && editable && doc.count > 0,
      canCancel: canManage && doc?.status === 'posted',
      failure: extra.failure,
      saved: extra.saved,
      line: { id: '', values: {}, ...extra.line },
      preset: extra.preset ? row(extra.preset) : null,
      badge: doc ? STATUS[doc.status] : null,
      text: doc
        ? { operation: operationOf(doc).label, kind: KIND[doc.kind], date: dmy(doc.date), total: `${trMoney(doc.total)} ${doc.currencyCode}` }
        : null,
      // Kayıtlı bordroda yalnızca işlemin alanları çizilir; yeni bordroda seçime göre açılır.
      fields: {
        partner: WITH_PARTNER.join(','),
        bank: WITH_BANK.join(','),
        money: WITH_MONEY.join(','),
        on: (list: string) => list.split(',').includes(op),
        has: (list: string) => !doc || list.split(',').includes(op),
      },
      instruments: (doc?.instruments ?? []).map(row),
      candidates: (doc?.candidates ?? []).map((i) => ({ ...row(i), checked: chosen.has(i.id) })),
      settlements: settlementRows(doc?.settlements ?? [], doc?.id),
      options: {
        operations: OPERATIONS.map(({ value, label }) => ({ value, label })),
        kinds: Object.entries(KIND).map(([value, label]) => ({ value, label })),
        partners: partners.map((p) => ({ value: p.id, label: p.name, sublabel: p.code })),
        accounts: accountOptions(lookups.accounts.filter((a) => usable(a.type))),
        bankAccounts: accountOptions(lookups.accounts.filter((a) => a.type === 'current')),
        currencies: lookups.currencies.map((c) => ({ value: c, label: c })),
        banks: lookups.banks.map((b) => ({ value: b.id, label: b.name })),
      },
      links: {
        index: slipUrl(ctx, 'index'),
        action: doc ? slipUrl(ctx, 'update', { id: doc.id }) : slipUrl(ctx, 'store'),
        self: doc ? slipUrl(ctx, 'show', { id: doc.id }) : '',
        lines: doc ? slipUrl(ctx, 'lines.store', { id: doc.id }) : '',
        choose: doc ? slipUrl(ctx, 'choose', { id: doc.id }) : '',
        removeLine: (lineId: string) => (doc ? slipUrl(ctx, 'lines.remove', { id: doc.id, lineId }) : ''),
        act: (action: string) => (doc ? slipUrl(ctx, 'act', { id: doc.id, action }) : ''),
      },
    },
    status
  )
}

const slipFailure = (error: unknown): FormFailure => {
  const failure = formFailure(error)
  const { direction, type, account, ...fields } = failure.fields
  return {
    ...failure,
    fields: { ...fields, ...(direction || type ? { op: direction ?? type! } : {}), ...(account ? { account, bank: account } : {}) },
  }
}

/** `?op=&kind=&instrument=`: evrak kaydındaki işlem düğmesinden gelir. */
export async function slipNew(ctx: HttpRequestContext): Promise<HttpResponse> {
  const op = OPERATIONS.find((o) => o.value === str(ctx.query.op))?.value ?? 'received:receive'
  const id = str(ctx.query.instrument)
  const preset = id ? await ctx.queries.ask(GetInstrument, { id }) : undefined
  const values: Values = {
    op,
    kind: preset?.kind ?? (str(ctx.query.kind) === 'note' ? 'note' : 'cheque'),
    partnerId: op.endsWith(':return') ? (preset?.partnerId ?? '') : str(ctx.query.partner),
    currencyCode: preset?.currencyCode ?? 'TRY',
    ...(preset?.bankAccountId && WITH_MONEY.includes(op) ? { account: `bank:${preset.bankAccountId}` } : {}),
  }
  return slipForm(ctx, undefined, values, preset ? { preset } : {})
}

export async function slipStore(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = pick(ctx, HEADER)
  const instrumentIds = picked(ctx)
  const [direction, type] = (v.op ?? '').split(':')
  try {
    const doc = await ctx.commands.dispatch(CreateInstrumentSlip, {
      ...slipInput(v),
      direction: direction as InstrumentDirectionDto,
      type: type as InstrumentSlipTypeDto,
      kind: v.kind as InstrumentKindDto,
      ...(instrumentIds.length ? { instrumentIds } : {}),
    })
    return respond.redirect(`${slipUrl(ctx, 'show', { id: doc.id })}?saved=created`)
  } catch (error) {
    const failure = slipFailure(error)
    const preset = instrumentIds[0] ? await ctx.queries.ask(GetInstrument, { id: instrumentIds[0] }) : undefined
    return slipForm(ctx, undefined, v, { failure, ...(preset ? { preset } : {}) }, 422)
  }
}

const SLIP_SAVED: Record<string, string> = translated({
  created: 'Taslak bordro açıldı. Çek ve senetleri ekleyip kesinleştirin.',
  header: 'Bordro güncellendi.',
  lines: 'Bordronun evrakı güncellendi.',
  post: 'Bordro kesinleşti; evrakın durumu, cari hesap ve kasa/banka güncellendi.',
  cancel: 'Bordro iptal edildi; evrak önceki durumuna döndü, ters kayıtlar yazıldı.',
})
const loadSlip = (ctx: HttpRequestContext) => ctx.queries.ask(GetInstrumentSlip, { id: ctx.params.id! })
const refOf = (ctx: HttpRequestContext) => ({ id: ctx.params.id!, version: Number(ctx.body.version) || 0 })
const saved = (ctx: HttpRequestContext, key: string) =>
  respond.redirect(`${slipUrl(ctx, 'show', { id: ctx.params.id! })}?saved=${key}`)

/** `?line=`: taslak giriş/veriş bordrosunda evrakı düzenlemeye açar. */
export async function slipShow(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await loadSlip(ctx)
  const message = SLIP_SAVED[str(ctx.query.saved)]
  const lineId = str(ctx.query.line)
  const editing =
    doc.status === 'draft' && doc.instruments.some((i) => i.id === lineId)
      ? await ctx.queries.ask(GetInstrument, { id: lineId })
      : undefined
  return slipForm(ctx, doc, slipValues(doc), {
    ...(message ? { saved: message } : {}),
    ...(editing
      ? {
          line: {
            id: editing.id,
            values: {
              ...Object.fromEntries(LINE.map((key) => [key, editing[key] ?? ''])),
              amount: decimalText(editing.amount),
            },
          },
        }
      : {}),
  })
}

export async function slipUpdate(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await loadSlip(ctx)
  // İşlem ve tür sonradan değişmez.
  const v = { ...pick(ctx, HEADER), op: `${doc.direction}:${doc.type}`, kind: doc.kind }
  try {
    await ctx.commands.dispatch(UpdateInstrumentSlip, { ...slipInput(v), ...refOf(ctx) })
    return saved(ctx, 'header')
  } catch (error) {
    return slipForm(ctx, doc, v, { failure: slipFailure(error) }, 422)
  }
}

export async function slipSaveLine(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = pick(ctx, LINE)
  const id = str(ctx.body.instrumentId)
  try {
    await ctx.commands.dispatch(SaveSlipInstrument, {
      ...refOf(ctx),
      ...(id ? { instrumentId: id } : {}),
      instrument: { ...v, serialNo: v.serialNo!, dueDate: v.dueDate!, amount: v.amount! },
    })
    return respond.redirect(`${slipUrl(ctx, 'show', { id: ctx.params.id! })}?saved=lines#lines`)
  } catch (error) {
    const failure = formFailure(error)
    const fields = Object.fromEntries(
      Object.entries(failure.fields).map(([key, message]) => [key.replace(/^instrument\./, ''), message])
    )
    const doc = await loadSlip(ctx)
    return slipForm(ctx, doc, slipValues(doc), { line: { id, values: v, failure: { ...failure, fields } } }, 422)
  }
}

/** Komutu çalıştırır; hata bordronun başında gösterilir. */
async function attempt(ctx: HttpRequestContext, key: string, run: () => Promise<unknown>): Promise<HttpResponse> {
  try {
    await run()
    return saved(ctx, key)
  } catch (error) {
    const failure = formFailure(error)
    const doc = await loadSlip(ctx)
    return slipForm(ctx, doc, slipValues(doc), { failure }, 422)
  }
}

export const slipRemoveLine = (ctx: HttpRequestContext) =>
  attempt(ctx, 'lines', () =>
    ctx.commands.dispatch(RemoveSlipInstrument, { ...refOf(ctx), instrumentId: ctx.params.lineId! })
  )
export const slipChoose = (ctx: HttpRequestContext) =>
  attempt(ctx, 'lines', () => ctx.commands.dispatch(SetSlipInstruments, { ...refOf(ctx), instrumentIds: picked(ctx) }))

export async function slipAct(ctx: HttpRequestContext): Promise<HttpResponse> {
  const action = ctx.params.action ?? ''
  if (action === 'post') return attempt(ctx, action, () => ctx.commands.dispatch(PostInstrumentSlip, refOf(ctx)))
  if (action === 'cancel')
    return attempt(ctx, action, () =>
      ctx.commands.dispatch(CancelInstrumentSlip, { ...refOf(ctx), reason: str(ctx.body.reason) })
    )
  if (action === 'delete') {
    const response = await attempt(ctx, action, () => ctx.commands.dispatch(DeleteInstrumentSlip, { id: ctx.params.id! }))
    return response.kind === 'redirect' ? respond.redirect(slipUrl(ctx, 'index')) : response
  }
  return respond.redirect(slipUrl(ctx, 'show', { id: ctx.params.id! }))
}

// --- Vade raporu --------------------------------------------------------------------------------

const BUCKET = translated({
  overdue: 'Vadesi geçen',
  d7: '0–7 gün',
  d30: '8–30 gün',
  d60: '31–60 gün',
  d90: '61–90 gün',
  later: '90 günden sonra',
} as const)

export async function maturity(ctx: HttpRequestContext): Promise<HttpResponse> {
  const r = await ctx.queries.ask(GetInstrumentMaturity, {})
  const cell = (t: { count: number; amount: string }) => ({ count: String(t.count), amount: trMoney(t.amount) })
  return respond.view('finance::reports/instruments', {
    asOf: dmy(r.asOf),
    empty: !r.states.length,
    buckets: r.buckets.map((b) => ({
      label: BUCKET[b.key],
      late: b.key === 'overdue',
      receivable: cell(b.receivable),
      payable: cell(b.payable),
    })),
    states: r.states.map((s) => ({
      direction: s.direction === 'received' ? __('Alınan') : __('Verilen'),
      state: INSTRUMENT_STATE[s.state].text,
      ...cell(s),
      href: `${ctx.url(`${LISTS[s.direction].route}.index`)}?state=${s.state}`,
    })),
  })
}
