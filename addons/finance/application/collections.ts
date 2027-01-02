/**
 * Tahsilat takibi (ADR-0081): vadesi geçmiş alacağı olan müşteriler, görüşme notları, ödeme sözünün tutulup tutulmadığı
 * ve cari sayfasının özeti. Durum saklanmaz; son görüşmeden ve görüşmeden sonra gelen paradan her okumada bulunur.
 */
import { Money, NotFoundError, ValidationError, __, sourceText } from '@atlas/kernel'
import { ID, type CommandHandlerRegistration, type HandlerContext, type InputIssue, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  AddCollectionNote,
  GetPartnerAccount,
  ListCollections,
  type CollectionNoteDto,
  type CollectionNoteInput,
  type CollectionRowDto,
  type PartnerAccountDto,
} from '../contracts/index.ts'
import { daysBetween } from '../domain/aging.ts'
import {
  COLLECTION_CHANNELS,
  COLLECTION_RESULTS,
  byUrgency,
  collectionState,
  needsCall,
  promiseKept,
  type CollectionChannel,
  type CollectionResult,
  type CollectionState,
} from '../domain/collection.ts'
import { agingAmounts, agingRows } from './aging.ts'
import { LEDGER_READ, LOCAL_CURRENCY, today, type FinanceDeps } from './deps.ts'
import { readAmount, readDate, readId, validator } from './documents.ts'
import { addDays } from './format.ts'
import { instrumentRisk } from './instruments.ts'
import { partnerNames } from './invoices.ts'
import { partnerBalance } from './ledger.ts'
import type { CollectionNoteRow, LedgerRow } from './rows.ts'
import { loadSettings } from './settings.ts'

type Ctx = Omit<HandlerContext, 'publish'>
export const PARTNER_RESOURCE = 'finance.partner'
export const COLLECT = { permission: 'finance.collection.manage' } as const
const zero = () => Money.zero(LOCAL_CURRENCY)
const local = (text: string) => Money.parse(text || '0', LOCAL_CURRENCY)
const newestFirst: { orderBy: Array<['created_at', 'desc']> } = { orderBy: [['created_at', 'desc']] }

/** Görüşmeden sonra kaydedilen tahsilat, çek ve senet; iptal edilen ve karşılıksız çıkan sayılmaz. */
export function paidSince(entries: readonly LedgerRow[], note: Pick<CollectionNoteRow, 'partner_id' | 'created_at'>): Money {
  const undone = new Set(entries.filter((e) => e.doc_type === 'payment_cancel' || e.doc_type === 'instrument_cancel' || e.doc_type === 'instrument_return').map((e) => e.instrument_id ?? e.doc_id))
  return entries
    .filter((e) => e.partner_id === note.partner_id && e.created_at > note.created_at && (e.doc_type === 'payment' || e.doc_type === 'instrument'))
    .filter((e) => !undone.has(e.instrument_id ?? e.doc_id))
    .reduce((sum, e) => sum.add(local(e.credit)), zero())
}

const talkOf = (n: CollectionNoteRow, entries: readonly LedgerRow[]) => ({
  result: n.result,
  promiseDate: n.promise_date,
  promiseAmount: n.promise_amount,
  followUpOn: n.follow_up_on,
  paidSince: paidSince(entries, n),
})

const toNote = (n: CollectionNoteRow, entries: readonly LedgerRow[], users: ReadonlyMap<string, string>): CollectionNoteDto => ({
  id: n.id,
  date: n.date,
  channel: n.channel,
  result: n.result,
  promiseDate: n.promise_date,
  promiseAmount: n.promise_amount,
  promiseKept: n.result === 'promised' ? promiseKept(talkOf(n, entries)) : null,
  followUpOn: n.follow_up_on,
  contactName: n.contact_name,
  note: n.note,
  userName: users.get(n.created_by ?? '') ?? '',
})

const userNames = async (deps: FinanceDeps) => new Map((await deps.refs.users()).map((u) => [u.id, u.name]))

export interface OpenPromise {
  readonly date: string
  readonly amount: Money
}
/** Günü gelmemiş ödeme sözlerinin kalan tutarı, cariye göre (nakit akış tahmini için) */
export async function openPromises(deps: FinanceDeps, entries: readonly LedgerRow[], date: string): Promise<ReadonlyMap<string, OpenPromise>> {
  const out = new Map<string, OpenPromise>()
  for (const [partnerId, last] of await lastNotes(deps)) {
    if (last.result !== 'promised' || last.promise_date < date) continue
    const left = local(last.promise_amount).subtract(paidSince(entries, last))
    if (!left.isNegative() && !left.isZero()) out.set(partnerId, { date: last.promise_date, amount: left })
  }
  return out
}

/** Carilerin son görüşmesi */
export async function lastNotes(deps: FinanceDeps): Promise<ReadonlyMap<string, CollectionNoteRow>> {
  const out = new Map<string, CollectionNoteRow>()
  for (const n of await deps.t.collectionNotes.find({}, newestFirst)) if (!out.has(n.partner_id)) out.set(n.partner_id, n)
  return out
}

/** Görüşmeyi yazar; gün verilmezse ayardaki süre kadar sonra yeniden aranır. */
export async function writeNote(deps: FinanceDeps, ctx: Ctx, input: Omit<CollectionNoteInput, 'result'> & { readonly result: CollectionResult }): Promise<string> {
  const day = today(ctx)
  const entries = await deps.t.ledger.find({ partner_id: input.partnerId })
  const { totals } = await agingRows(deps, entries, 'receivable', day, input.partnerId)
  const { overdue } = agingAmounts(totals)
  const promised = input.result === 'promised'
  const issues: InputIssue[] = []
  if (promised && !input.promiseDate) issues.push({ path: 'promiseDate', message: __('söz verilen günü yazın') })
  if (promised && input.promiseDate && input.promiseDate < day) issues.push({ path: 'promiseDate', message: __('geçmiş bir gün olamaz') })
  const amount = input.promiseAmount || overdue
  if (promised && local(amount).isZero()) issues.push({ path: 'promiseAmount', message: __('söz verilen tutarı yazın') })
  if (!promised && input.followUpOn && input.followUpOn < day) issues.push({ path: 'followUpOn', message: __('geçmiş bir gün olamaz') })
  if (input.result === 'disputed' && !input.note) issues.push({ path: 'note', message: __('neye itiraz ettiğini yazın') })
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
  const { collectionFollowDays } = await loadSettings(deps)
  const id = ctx.newId()
  await deps.t.collectionNotes.insert({
    id,
    company_id: ctx.companyId!,
    partner_id: input.partnerId,
    date: day,
    channel: input.channel,
    result: input.result,
    promise_date: promised ? input.promiseDate! : '',
    promise_amount: promised ? local(amount).toDecimalString() : '',
    follow_up_on: promised ? input.promiseDate! : input.followUpOn || addDays(day, collectionFollowDays),
    contact_name: input.contactName ?? '',
    note: input.note ?? '',
    overdue,
    created_by: ctx.principal?.userId ?? null,
    created_at: ctx.now().toISOString(),
  })
  ctx.audit.resource(PARTNER_RESOURCE, input.partnerId, { collection: { after: input.result } })
  return id
}

/** Faturaya bağlanmamış parası gecikmiş borcunu karşılayan müşteri aranmaz; parası faturaya bağlanır. */
const isLate = (a: { overdue: string; unapplied: string }) => local(a.overdue).compare(local(a.unapplied)) > 0

export function collectionQueryHandlers(deps: FinanceDeps) {
  const list: QueryHandlerRegistration<Record<string, never>, CollectionRowDto[]> = {
    query: ListCollections,
    access: LEDGER_READ,
    async handle(_input, ctx) {
      const day = today(ctx)
      const entries = await deps.t.ledger.find({})
      const { partners } = await agingRows(deps, entries, 'receivable', day)
      const late = [...partners].filter(([, p]) => isLate(agingAmounts(p.sums)))
      if (!late.length) return []
      const [notes, names, phones, users] = await Promise.all([lastNotes(deps), partnerNames(deps, late.map(([id]) => id)), deps.partners.phones(), userNames(deps)])
      const byPartner = Map.groupBy(entries, (e) => e.partner_id)
      return late
        .map(([partnerId, p]) => {
          const own = byPartner.get(partnerId) ?? []
          const last = notes.get(partnerId)
          const state: CollectionState = collectionState(last && talkOf(last, own), day)
          const { overdue, unapplied } = agingAmounts(p.sums)
          return {
            partnerId,
            partnerCode: names.get(partnerId)?.code ?? '',
            partnerName: names.get(partnerId)?.name ?? '',
            phone: phones.get(partnerId) ?? '',
            overdue,
            oldestDays: p.oldest,
            unapplied,
            state,
            needsCall: needsCall(state),
            last: last ? toNote(last, own, users) : null,
          }
        })
        .sort((a, b) => byUrgency({ state: a.state, overdue: local(a.overdue) }, { state: b.state, overdue: local(b.overdue) }))
    },
  }

  const account: QueryHandlerRegistration<{ id: string }, PartnerAccountDto> = {
    query: GetPartnerAccount,
    access: LEDGER_READ,
    validate: validator((r) => ({ id: r.text('id', { required: true, pattern: ID }) ?? '' })),
    async handle({ id }, ctx) {
      const day = today(ctx)
      const entries = await deps.t.ledger.find({ partner_id: id })
      const [card, names, receivable, payable, balance, cheques, rows, users] = await Promise.all([
        deps.partners.get(id),
        partnerNames(deps, [id]),
        agingRows(deps, entries, 'receivable', day, id),
        agingRows(deps, entries, 'payable', day, id),
        partnerBalance(deps, id, '9999-12-31'),
        instrumentRisk(deps, id, day),
        deps.t.collectionNotes.find({ partner_id: id }, newestFirst),
        userNames(deps),
      ])
      const name = names.get(id)
      if (!card && !name) throw new NotFoundError(__('Cari bulunamadı.'))
      const sideOf = (r: Awaited<ReturnType<typeof agingRows>>) => {
        const { total, overdue, unapplied } = agingAmounts(r.totals)
        return { total, overdue, unapplied, oldestDays: r.partners.get(id)?.oldest ?? 0 }
      }
      const owed = sideOf(receivable)
      const cancelled = new Set(entries.filter((e) => e.doc_type === 'payment_cancel').map((e) => e.doc_id))
      const receipt = entries
        .filter((e) => e.doc_type === 'payment' && Number(e.credit) > 0 && !cancelled.has(e.doc_id))
        .sort((a, b) => b.date.localeCompare(a.date))[0]
      return {
        id,
        code: card?.code ?? name?.code ?? '',
        name: card?.name ?? name?.name ?? '',
        isCustomer: card?.roles.includes('customer') ?? Number(owed.total) > 0,
        isSupplier: card?.roles.includes('supplier') ?? false,
        phone: card?.accountant?.phone || card?.phone || '',
        email: card?.accountant?.email || card?.email || '',
        contactName: card?.accountant?.name ?? '',
        salesRepName: users.get(card?.salesRepUserId ?? '') ?? '',
        riskStatus: card?.riskStatus ?? '',
        creditLimit: card?.creditLimit ?? null,
        creditLimitCurrency: card?.creditLimitCurrency ?? null,
        balance: balance.balance,
        receivable: owed,
        payable: sideOf(payable),
        cheques: cheques.toDecimalString(),
        exposure: local(balance.balance).add(cheques).toDecimalString(),
        averageDelay: await averageDelay(deps, id, entries, day),
        lastReceipt: receipt ? { date: receipt.date, amount: receipt.credit } : null,
        state: isLate(owed) ? collectionState(rows[0] && talkOf(rows[0], entries), day) : null,
        notes: rows.map((n) => toNote(n, entries, users)),
      }
    },
  }
  return [list, account]
}

/** Son bir yılda kapanan satış faturası tutarlarının vadesine göre gecikmesi; erken ödeme eksi sayılır. */
async function averageDelay(deps: FinanceDeps, partnerId: string, entries: readonly LedgerRow[], day: string): Promise<number | null> {
  const invoices = new Map(entries.filter((e) => e.doc_type === 'invoice' && Number(e.debit) > 0).map((e) => [e.id, e]))
  const received = new Set(entries.filter((e) => e.doc_type === 'payment' || e.doc_type === 'instrument').map((e) => e.id))
  const since = addDays(day, -365)
  const closed = (await deps.t.reconciliations.find({ partner_id: partnerId })).filter((r) => r.date >= since && invoices.has(r.debit_entry_id) && received.has(r.credit_entry_id))
  let [weight, sum] = [0, 0]
  for (const r of closed) {
    const installment = r.debit_installment_id ? await deps.t.installments.findOne({ id: r.debit_installment_id }) : undefined
    const amount = Number(r.amount)
    weight += amount
    sum += amount * daysBetween(installment?.due_date ?? invoices.get(r.debit_entry_id)!.due_date, r.date)
  }
  return weight ? Math.round(sum / weight) : null
}

export function collectionCommandHandlers(deps: FinanceDeps) {
  const add: CommandHandlerRegistration<CollectionNoteInput, { id: string }> = {
    command: AddCollectionNote,
    access: COLLECT,
    validate: validator((r): CollectionNoteInput => {
      const partnerId = readId(r, 'partnerId')
      if (!partnerId) r.issues.push({ path: 'partnerId', message: __('zorunlu') })
      const channel = r.text('channel', { required: true }) as CollectionChannel
      if (channel && !COLLECTION_CHANNELS.includes(channel)) r.issues.push({ path: 'channel', message: __('geçersiz') })
      const result = r.text('result', { required: true }) as CollectionResult
      if (result && !COLLECTION_RESULTS.includes(result)) r.issues.push({ path: 'result', message: __('geçersiz') })
      const [promiseDate, followUpOn, promiseAmount] = [readDate(r, 'promiseDate'), readDate(r, 'followUpOn'), readAmount(r, 'promiseAmount', false)]
      const [contactName, note] = [r.text('contactName', { max: 200 }), r.text('note', { max: 1000 })]
      return {
        partnerId: partnerId ?? '',
        channel,
        result,
        ...(promiseDate ? { promiseDate } : {}),
        ...(promiseAmount ? { promiseAmount } : {}),
        ...(followUpOn ? { followUpOn } : {}),
        ...(contactName ? { contactName } : {}),
        ...(note ? { note } : {}),
      }
    }),
    async handle(input, ctx) {
      if (!(await deps.partners.get(input.partnerId))) throw new NotFoundError(__('Cari bulunamadı.'))
      const id = await writeNote(deps, ctx, input)
      await ctx.activity.note(PARTNER_RESOURCE, input.partnerId, input.result === 'promised' ? sourceText('Müşteri ödeme sözü verdi.') : sourceText('Tahsilat görüşmesi yazıldı.'))
      return { id }
    },
  }
  return [add]
}
