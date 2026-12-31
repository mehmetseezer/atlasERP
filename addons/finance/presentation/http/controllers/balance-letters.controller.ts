/** Finans · Cari mutabakat: aday listesi, mektup, yanıt ve A4 çıktı. */
import { __, translated, decimalText } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  AnswerBalanceLetter,
  CreateBalanceLetters,
  GetBalanceLetter,
  ListBalanceCandidates,
  ListBalanceLetters,
  type BalanceLetterDetailDto,
  type BalanceLetterStatus,
  type CurrencyBalanceDto,
} from '../../../contracts/index.ts'
import { dmy, formFailure, str, trMoney, type FormFailure } from '../form-errors.ts'

type Extra = { failure?: FormFailure; picks?: readonly string[]; values?: Record<string, string> }
const DATE = /^\d{4}-\d{2}-\d{2}$/
const PICK = 'pick_'
const STATUS: Record<BalanceLetterStatus, { text: string; variant: string }> = translated({
  open: { text: 'Yanıt bekleniyor', variant: 'info' },
  agreed: { text: 'Mutabık', variant: 'success' },
  disputed: { text: 'Mutabık değil', variant: 'danger' },
  cancelled: { text: 'İptal', variant: 'neutral' },
})
const abs = (v: string) => (v.startsWith('-') ? v.slice(1) : v)
/** Cari açısından yön: pozitif bakiye carinin borcudur */
const sideText = (v: string, currency: string) => `${trMoney(abs(v))} ${currency}${Number(v) > 0 ? (' ' + __('borçlu')) : Number(v) < 0 ? (' ' + __('alacaklı')) : ''}`
const foreign = (list: readonly CurrencyBalanceDto[]) => list.map((c) => sideText(c.balance, c.currencyCode)).join(', ')

async function list(ctx: HttpRequestContext, date: string, extra: Extra = {}, code?: number): Promise<HttpResponse> {
  const canManage = await ctx.can('finance.balance-letter.manage')
  const day = DATE.test(date) ? date : ''
  const [letters, candidates] = await Promise.all([ctx.queries.ask(ListBalanceLetters, {}), canManage && day ? ctx.queries.ask(ListBalanceCandidates, { date: day }) : undefined])
  const created = Number(ctx.query.created) || 0
  const skipped = Number(ctx.query.skipped) || 0
  return respond.view(
    'finance::balance-letters/index',
    {
      canManage,
      date: day,
      candidates: candidates?.map((c) => ({
        id: c.partnerId,
        name: c.partnerName,
        code: c.partnerCode,
        balance: sideText(c.balance, 'TRY'),
        foreign: foreign(c.currencies),
        letter: c.letterNo,
        picked: !c.letterNo && (!extra.picks || extra.picks.includes(c.partnerId)),
      })) ?? null,
      rows: letters.map((l) => ({
        number: l.number,
        partner: l.partnerName,
        date: dmy(l.date),
        balance: sideText(l.balance, 'TRY'),
        badge: STATUS[l.status],
        answer: dmy(l.answerDate),
        href: ctx.url('balance-letters.show', { id: l.id }),
      })),
      links: { self: ctx.url('balance-letters.index'), create: ctx.url('balance-letters.store'), printAll: `${ctx.url('balance-letters.print')}?date=${day}` },
      printable: !!candidates?.some((c) => c.letterNo),
      ...(ctx.query.created !== undefined ? { saved: __('{created} mektup hazırlandı{skipped}.', { created, skipped: skipped ? __(', {skipped} carinin bu tarihte mektubu vardı', { skipped }) : '' }) } : {}),
      ...extra,
    },
    code
  )
}
export const index = (ctx: HttpRequestContext) => list(ctx, str(ctx.query.date))

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const date = str(ctx.body.date)
  const partnerIds = Object.keys(ctx.body).filter((k) => k.startsWith(PICK)).map((k) => k.slice(PICK.length))
  if (!partnerIds.length) return list(ctx, date, { failure: { message: __('Listeden en az bir cari seçin.'), fields: {} }, picks: [] }, 422)
  try {
    const r = await ctx.commands.dispatch(CreateBalanceLetters, { date, partnerIds })
    return respond.redirect(`${ctx.url('balance-letters.index')}?date=${date}&created=${r.created}&skipped=${r.skipped}`)
  } catch (error) {
    return list(ctx, date, { failure: formFailure(error), picks: partnerIds }, 422)
  }
}

async function detail(ctx: HttpRequestContext, extra: Extra = {}, code?: number): Promise<HttpResponse> {
  const id = ctx.params.id!
  const l = await ctx.queries.ask(GetBalanceLetter, { id })
  return respond.view(
    'finance::balance-letters/show',
    {
      letter: {
        ...l,
        date: dmy(l.date),
        balance: sideText(l.balance, 'TRY'),
        foreign: foreign(l.currencies),
        badge: STATUS[l.status],
        answerDate: dmy(l.answerDate),
        answerBalance: l.answerBalance ? sideText(l.answerBalance, 'TRY') : '',
      },
      changed: l.currentBalance ? __('Mektuptan sonra {date} ve öncesine kayıt girilmiş; bu tarihteki bakiye şimdi {currentBalance}.', { date: dmy(l.date), currentBalance: sideText(l.currentBalance, 'TRY') }) : '',
      editable: l.status !== 'cancelled' && (await ctx.can('finance.balance-letter.manage')),
      statuses: [
        { value: 'open', label: __('Yanıt bekleniyor') },
        { value: 'agreed', label: __('Mutabık') },
        { value: 'disputed', label: __('Mutabık değil') },
        { value: 'cancelled', label: __('İptal') },
      ],
      values: { status: l.status, answerBalance: decimalText(l.answerBalance), note: l.answerNote },
      links: {
        index: ctx.url('balance-letters.index'),
        answer: ctx.url('balance-letters.answer', { id }),
        print: ctx.url('balance-letters.print-one', { id }),
        ledger: ctx.url('partners.show', { id: l.partnerId }),
      },
      ...(ctx.query.saved ? { saved: __('Kaydedildi.') } : {}),
      ...extra,
    },
    code
  )
}
export const show = (ctx: HttpRequestContext) => detail(ctx)

export async function answer(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  const values = { status: str(ctx.body.status), answerBalance: str(ctx.body.answerBalance), note: str(ctx.body.note) }
  try {
    await ctx.commands.dispatch(AnswerBalanceLetter, { id, version: Number(ctx.body.version), ...values, status: values.status as BalanceLetterStatus })
    return respond.redirect(`${ctx.url('balance-letters.show', { id })}?saved=1`)
  } catch (error) {
    return detail(ctx, { failure: formFailure(error), values }, 422)
  }
}

const letterView = (l: BalanceLetterDetailDto) => ({
  number: l.number,
  partner: l.partnerName,
  taxNumber: l.partnerTaxNumber,
  date: dmy(l.date),
  today: dmy(localDate(new Date())),
  rows: [{ currency: 'TRY', balance: l.balance }, ...l.currencies.map((c) => ({ currency: c.currencyCode, balance: c.balance }))].map((c) => ({
    currency: c.currency,
    debit: Number(c.balance) > 0 ? trMoney(c.balance) : '–',
    credit: Number(c.balance) < 0 ? trMoney(abs(c.balance)) : '–',
  })),
  // Dövizli hareketin TL karşılığı TRY satırının içindedir.
  hasForeign: l.currencies.length > 0,
})
const printView = (letters: readonly BalanceLetterDetailDto[], back: string) => {
  const company = letters[0]?.company
  return respond.view('finance::balance-letters/print', {
    back,
    company: {
      name: company?.name ?? '',
      address: company?.address ?? '',
      email: company?.email ?? '',
      logoUrl: company?.logoUrl ?? '',
      facts: [
        { label: __('Vergi dairesi / no'), value: `${company?.taxOffice ?? ''} ${company?.taxNumber ?? ''}`.trim() },
        { label: __('Telefon'), value: company?.phone ?? '' },
        { label: __('E-posta'), value: company?.email ?? '' },
      ].filter((f) => f.value),
    },
    letters: letters.map(letterView),
  })
}
export const printOne = async (ctx: HttpRequestContext): Promise<HttpResponse> =>
  printView([await ctx.queries.ask(GetBalanceLetter, { id: ctx.params.id! })], ctx.url('balance-letters.show', { id: ctx.params.id! }))

/** Bir günün bütün geçerli mektupları, her biri ayrı sayfada */
export async function print(ctx: HttpRequestContext): Promise<HttpResponse> {
  const date = str(ctx.query.date)
  const letters: BalanceLetterDetailDto[] = []
  for (const l of await ctx.queries.ask(ListBalanceLetters, {}))
    if (l.date === date && l.status !== 'cancelled') letters.push(await ctx.queries.ask(GetBalanceLetter, { id: l.id }))
  return printView(letters, `${ctx.url('balance-letters.index')}?date=${DATE.test(date) ? date : ''}`)
}
