/**
 * Dönem sonu değerleme (Modül Kitapçığı finance, iş kuralı 9): açık döviz cari kalemleri, kasa ve banka
 * bakiyeleri verilen günün kuruyla değerlenir. Cari farkı ertesi gün geri alınır; kapatmada gerçekleşen fark
 * böylece iki kez yazılmaz. Kasa ve banka farkı kalıcıdır ve sonraki değerlemenin defter değerine girer.
 */
import { ConflictError, DomainError, Money, NotFoundError, convertMoney, __ } from '@atlas/kernel'
import { ID, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  CanPostOnDate,
  CancelFxRevaluation,
  FxRevaluationCancelledV1,
  FxRevaluationPostedV1,
  GetFxRevaluation,
  ListFxRevaluations,
  PostFxRevaluation,
  PreviewFxRevaluation,
  type FxRevaluationDetailDto,
  type FxRevaluationDto,
  type FxRevaluationLineDto,
  type FxRevaluationPreviewDto,
} from '../contracts/index.ts'
import { TYPE_INFO } from '../domain/invoice.ts'
import { openSlicesAt } from './aging.ts'
import { FX_REVALUATION_SEQUENCE, LOCAL_CURRENCY, today, type FinanceDeps } from './deps.ts'
import { readDate, readRef, validator, type Ref } from './documents.ts'
import { partnerNames } from './invoices.ts'
import type { FxRevaluationLineRow, FxRevaluationRow } from './rows.ts'
import { invoiceTypes, isDebit } from './settlement.ts'

const MANAGE = { permission: 'finance.fx.manage' } as const
const RESOURCE = 'finance.fx-revaluation'
type Kind = FxRevaluationLineRow['kind']
type Line = Omit<FxRevaluationLineRow, 'id' | 'company_id' | 'revaluation_id'>
const tl = (text: string) => Money.parse(text, LOCAL_CURRENCY)
const zero = () => Money.zero(LOCAL_CURRENCY)

interface Position {
  readonly kind: Kind
  readonly refId: string
  readonly currency: string
  amount: Money
  carrying: Money
}

/** Verilen günün sonunda döviz bakiyeleri ve defter değerleri */
async function positionsAt(deps: FinanceDeps, date: string): Promise<Position[]> {
  const found = new Map<string, Position>()
  const add = (kind: Kind, refId: string, amount: Money, carrying: Money) => {
    const key = `${kind}|${refId}|${amount.currency}`
    const p = found.get(key)
    if (!p) found.set(key, { kind, refId, currency: amount.currency, amount, carrying })
    else {
      p.amount = p.amount.add(amount)
      p.carrying = p.carrying.add(carrying)
    }
  }
  const entries = (await deps.t.ledger.select({ where: { currency_code: { not: LOCAL_CURRENCY } } })).filter((e) => e.date <= date)
  const slices = await openSlicesAt(deps, entries, date)
  const types = await invoiceTypes(deps, slices.map((s) => s.entry))
  const partners = [...new Set(slices.map((s) => s.entry.partner_id))]
  const roles = new Map(await Promise.all(partners.map(async (id) => [id, (await deps.partners.get(id))?.roles ?? []] as const)))
  for (const s of slices) {
    const type = types.get(s.entry.doc_id)
    // Muhasebenin aynı hareketi yazdığı hesap: tahsilat alıcıya, ödeme satıcıya; tek rollü caride o role.
    const [usual, other] = isDebit(s.entry) === (s.entry.doc_type === 'payment') ? (['supplier', 'customer'] as const) : (['customer', 'supplier'] as const)
    const own = roles.get(s.entry.partner_id)!
    const role = type ? TYPE_INFO[type].role : own.includes(other) && !own.includes(usual) ? other : usual
    add(role, s.entry.partner_id, s.amount, s.local)
  }
  for (const m of await deps.t.moneyMoves.select({ where: { currency_code: { not: LOCAL_CURRENCY } } })) {
    if (m.date > date) continue
    const out = Number(m.amount_in) === 0
    const signed = (value: Money) => (out ? value.negate() : value)
    add(m.account_type, m.account_id, signed(Money.parse(out ? m.amount_out : m.amount_in, m.currency_code)), signed(tl(m.amount_local)))
  }
  const posted = (await deps.t.fxRevaluations.find({ status: 'posted' })).filter((r) => r.date <= date)
  for (const r of posted)
    for (const l of await deps.t.fxRevaluationLines.find({ revaluation_id: r.id }))
      if (l.kind === 'cashbox' || l.kind === 'bank') add(l.kind, l.ref_id, Money.zero(r.currency_code), tl(l.difference))
  return [...found.values()]
}

const totals = (lines: readonly Pick<Line, 'difference'>[]) => {
  const sum = (negative: boolean) => lines.map((l) => tl(l.difference)).filter((m) => m.isNegative() === negative).reduce((s, m) => s.add(m), zero())
  return { gain: sum(false).toDecimalString(), loss: sum(true).negate().toDecimalString() }
}

/** Para birimine göre fark satırları; farkı olmayan bakiye listeye girmez. */
async function evaluate(deps: FinanceDeps, date: string) {
  const groups = new Map<string, Position[]>()
  for (const p of await positionsAt(deps, date)) {
    if (p.amount.isZero() && p.carrying.isZero()) continue
    groups.set(p.currency, [...(groups.get(p.currency) ?? []), p])
  }
  const posted = await deps.t.fxRevaluations.find({ status: 'posted' })
  return Promise.all(
    [...groups].sort(([a], [b]) => a.localeCompare(b)).map(async ([currency, positions]) => {
      const rate = await deps.refs.rate(currency, date)
      const later = posted.find((r) => r.currency_code === currency && r.date >= date)
      const lines = !rate
        ? []
        : positions.flatMap((p): Line[] => {
            const valued = convertMoney(p.amount, rate, LOCAL_CURRENCY)
            const difference = valued.subtract(p.carrying)
            if (difference.isZero()) return []
            return [{ kind: p.kind, ref_id: p.refId, amount_currency: p.amount.toDecimalString(), carrying: p.carrying.toDecimalString(), valued: valued.toDecimalString(), difference: difference.toDecimalString() }]
          })
      const problem = later
        ? __('{date} tarihli {number} değerlemesi var; önce onu iptal edin', { date: later.date, number: later.number })
        : rate
          ? ''
          : __('{date} için {currency} kuru yok; önce kuru girin', { date, currency })
      return { currency, rate: rate ?? '', lines, problem, ...totals(lines) }
    })
  )
}

/** Günü değerlenmemiş para birimleri; aynı güne ya da sonrasına değerleme yapılmışsa iş kalmamıştır. */
export async function missingRevaluations(deps: FinanceDeps, date: string) {
  const posted = await deps.t.fxRevaluations.select({ where: { status: 'posted', date: { from: date } } })
  return (await evaluate(deps, date))
    .filter((c) => (c.lines.length || !c.rate) && !posted.some((r) => r.currency_code === c.currency))
    .map((c) => ({ currencyCode: c.currency, gain: c.gain, loss: c.loss, rateMissing: !c.rate }))
}

async function toLines(deps: FinanceDeps, lines: readonly Line[]): Promise<FxRevaluationLineDto[]> {
  const partner = lines.filter((l) => l.kind === 'customer' || l.kind === 'supplier').map((l) => l.ref_id)
  const [partners, boxes, banks] = await Promise.all([partnerNames(deps, [...new Set(partner)]), deps.t.cashboxes.find({}), deps.t.bankAccounts.find({})])
  const names = new Map([...[...partners].map(([id, p]) => [id, p.name] as const), ...[...boxes, ...banks].map((a) => [a.id, a.name] as const)])
  const order: Kind[] = ['customer', 'supplier', 'cashbox', 'bank']
  return lines
    .map((l) => ({ kind: l.kind, refId: l.ref_id, name: names.get(l.ref_id) ?? '', amountCurrency: l.amount_currency, carrying: l.carrying, valued: l.valued, difference: l.difference }))
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.name.localeCompare(b.name, 'tr'))
}
const toDto = (r: FxRevaluationRow): FxRevaluationDto => ({
  id: r.id,
  number: r.number,
  date: r.date,
  currencyCode: r.currency_code,
  rate: r.rate,
  gain: r.gain,
  loss: r.loss,
  status: r.status,
  cancelReason: r.cancel_reason,
  version: r.version,
})

const readDay = validator((r) => {
  const date = readDate(r, 'date')
  if (!date) r.issues.push({ path: 'date', message: __('zorunlu') })
  return { date: date ?? '' }
})

export function fxRevaluationQueryHandlers(deps: FinanceDeps) {
  const preview: QueryHandlerRegistration<{ date: string }, FxRevaluationPreviewDto> = {
    query: PreviewFxRevaluation,
    access: MANAGE,
    validate: readDay,
    async handle({ date }) {
      const found = await evaluate(deps, date)
      return {
        date,
        currencies: await Promise.all(
          found
            .filter((c) => c.lines.length || c.problem)
            .map(async (c) => ({ currencyCode: c.currency, rate: c.rate, gain: c.gain, loss: c.loss, problem: c.problem, lines: await toLines(deps, c.lines) }))
        ),
      }
    },
  }
  const list: QueryHandlerRegistration<Record<string, never>, FxRevaluationDto[]> = {
    query: ListFxRevaluations,
    access: MANAGE,
    handle: async () => (await deps.t.fxRevaluations.find({}, { orderBy: [['date', 'desc'], ['number', 'desc']] })).map(toDto),
  }
  const get: QueryHandlerRegistration<{ id: string }, FxRevaluationDetailDto> = {
    query: GetFxRevaluation,
    access: MANAGE,
    validate: validator((r) => ({ id: r.text('id', { required: true, pattern: ID }) ?? '' })),
    async handle({ id }) {
      const r = await deps.t.fxRevaluations.findOne({ id })
      if (!r) throw new NotFoundError(__('Değerleme bulunamadı.'))
      return { ...toDto(r), lines: await toLines(deps, await deps.t.fxRevaluationLines.find({ revaluation_id: id })) }
    },
  }
  return [preview, list, get]
}

const nextDay = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
const isPartner = (l: Pick<Line, 'kind'>) => l.kind === 'customer' || l.kind === 'supplier'

export function fxRevaluationCommandHandlers(deps: FinanceDeps) {
  const post: CommandHandlerRegistration<{ date: string }, FxRevaluationDto[]> = {
    command: PostFxRevaluation,
    access: MANAGE,
    validate: readDay,
    async handle({ date }, ctx) {
      if (date > today(ctx)) throw new DomainError(__('İleri tarihli değerleme yapılamaz.'))
      const found = (await evaluate(deps, date)).filter((c) => c.lines.length || c.problem)
      const problems = found.filter((c) => c.problem)
      if (problems.length) throw new DomainError(problems.map((c) => c.problem).join('; '))
      if (!found.length) throw new DomainError(__('Bu tarihte kur farkı doğuran döviz bakiyesi yok.'))
      const bankTypes = new Map((await deps.t.bankAccounts.find({})).map((b) => [b.id, b.type]))
      const out: FxRevaluationDto[] = []
      for (const c of found) {
        const now = ctx.now().toISOString()
        const id = ctx.newId()
        await ctx.extensions.require(CanPostOnDate, { date, documentType: 'fx_revaluation', documentId: id })
        const row: FxRevaluationRow = {
          id,
          company_id: ctx.companyId!,
          number: await ctx.sequences.next(FX_REVALUATION_SEQUENCE.code, { date }),
          date,
          currency_code: c.currency,
          rate: c.rate,
          gain: c.gain,
          loss: c.loss,
          status: 'posted',
          cancel_reason: '',
          created_by: ctx.principal?.userId ?? null,
          version: 1,
          created_at: now,
          updated_at: now,
        }
        await deps.t.fxRevaluations.insert(row)
        for (const l of c.lines) await deps.t.fxRevaluationLines.insert({ ...l, id: ctx.newId(), company_id: ctx.companyId!, revaluation_id: id })
        const publish = (lines: readonly Line[], on: string, reversal: boolean) =>
          ctx.publish(FxRevaluationPostedV1, {
            revaluationId: id,
            revaluationNo: row.number,
            date: on,
            currencyCode: c.currency,
            rate: c.rate,
            reversal,
            lines: lines.map((l) => ({
              kind: l.kind,
              refId: l.ref_id,
              bankAccountType: l.kind === 'bank' ? (bankTypes.get(l.ref_id) ?? '') : '',
              difference: reversal ? tl(l.difference).negate().toDecimalString() : l.difference,
            })),
          })
        publish(c.lines, date, false)
        const partners = c.lines.filter(isPartner)
        if (partners.length) publish(partners, nextDay(date), true)
        ctx.audit.resource(RESOURCE, id, { number: { after: row.number } })
        out.push(toDto(row))
      }
      return out
    },
  }
  const cancel: CommandHandlerRegistration<Ref & { reason: string }, FxRevaluationDto> = {
    command: CancelFxRevaluation,
    access: MANAGE,
    validate: validator((r) => ({ ...readRef(r), reason: r.text('reason', { required: true, max: 500 }) ?? '' })),
    async handle({ id, version, reason }, ctx: HandlerContext) {
      const r = await deps.t.fxRevaluations.lockForUpdate({ id })
      if (!r) throw new NotFoundError(__('Değerleme bulunamadı.'))
      if (r.status !== 'posted') throw new ConflictError(__('Değerleme zaten iptal edilmiş.'))
      const later = (await deps.t.fxRevaluations.find({ currency_code: r.currency_code, status: 'posted' })).find((x) => x.date > r.date)
      if (later) throw new ConflictError(__('Sonraki değerleme bunun üzerine kurulu; önce {number} iptal edilmeli.', { number: later.number }))
      const partners = (await deps.t.fxRevaluationLines.find({ revaluation_id: id })).some(isPartner)
      const dates = partners ? [r.date, nextDay(r.date)] : [r.date]
      await ctx.extensions.require(CanPostOnDate, { date: r.date, documentType: 'fx_revaluation', documentId: id })
      await deps.t.fxRevaluations.updateVersioned({ id }, version, { status: 'cancelled', cancel_reason: reason, updated_at: ctx.now().toISOString() })
      // Ters fiş, fişin kendi gününe yazılır: değerleme hiç yapılmamış gibi olur.
      dates.forEach((date, i) => ctx.publish(FxRevaluationCancelledV1, { revaluationId: id, revaluationNo: r.number, date, reversal: i === 1, reason }))
      ctx.audit.resource(RESOURCE, id, { status: { before: 'posted', after: 'cancelled' }, reason: { after: reason } })
      return toDto((await deps.t.fxRevaluations.findOne({ id }))!)
    },
  }
  return [post, cancel]
}
