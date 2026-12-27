/**
 * Çek/senet bordrosu (Modül Kitapçığı finance, "Durum makinesi", iş kuralları 7, 10, 14; ADR-0021):
 * taslak → kesinleşmiş → iptal. Kesinleşmede numara alınır, evrakların durumu değişir, cari ve kasa/banka
 * defterine yazılır, `finance.instrument-slip-posted.v1` yayımlanır. İptal, evrakların son hareketi olan
 * bordroda yapılır ve iki deftere ters kayıt yazar.
 */
import {
  AuthorizationError,
  ConflictError,
  DomainError,
  Money,
  NotFoundError,
  isValidTckn,
  isValidVkn,
  __,
  sourceText,
  translated,
} from '@atlas/kernel'
import {
  ID,
  InputReader,
  readPageRequest,
  tablePage,
  type CommandHandlerRegistration,
  type HandlerContext,
  type InputIssue,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import {
  CanPostOnDate,
  CancelInstrumentSlip,
  CreateInstrumentSlip,
  DeleteInstrumentSlip,
  GetInstrumentSlip,
  InstrumentSlipCancelledV1,
  InstrumentSlipPostedV1,
  PageInstrumentSlips,
  PostInstrumentSlip,
  RemoveSlipInstrument,
  SaveSlipInstrument,
  SetSlipInstruments,
  UpdateInstrumentSlip,
  type CreateInstrumentSlipInput,
  type InstrumentInput,
  type InstrumentSlipDetailDto,
  type InstrumentSlipDto,
  type InstrumentSlipFilter,
  type InstrumentSlipInput,
} from '../contracts/index.ts'
import {
  SLIP_TYPES,
  duplicateKey,
  isEntrySlip,
  isReleased,
  normalizeSerial,
  partnerEffects,
  slipRule,
  type InstrumentKind,
  type InstrumentState,
  type SlipRule,
  type SlipType,
} from '../domain/instrument.ts'
import { isSettling, type DocumentStatus } from '../domain/settlement.ts'
import {
  accountNames,
  addMove,
  findAccount,
  hiddenCashboxes,
  requireCancelDates,
  reversalDate,
  accountSearch,
  type Account,
} from './accounts.ts'
import {
  DATE,
  INSTRUMENT_RESOURCE,
  INSTRUMENT_SLIP_RESOURCE,
  INSTRUMENT_SLIP_SEQUENCE,
  LOCAL_CURRENCY,
  today,
  type FinanceDeps,
} from './deps.ts'
import { releaseBankLines } from './bank-release.ts'
import { failOn, localAmount, readAmount, readDate, readId, readRef, validator, type Ref } from './documents.ts'
import {
  INSTRUMENT_READ,
  KIND_LABEL,
  STATE_LABEL,
  instrumentLink,
  instrumentResource,
  movesOfInstrument,
  readDirection,
  toInstruments,
} from './instruments.ts'
import { partnerNames, partnerSearch } from './invoices.ts'
import type { InstrumentMoveRow, InstrumentRow, InstrumentSlipRow, LedgerRow } from './rows.ts'
import { matchesOfEntry, reverseEntry, settleAgainst, settleFifo, toSettlements } from './settlement.ts'
import { loadSettings } from './settings.ts'

type Ctx = HandlerContext
const MANAGE = { permission: 'finance.instrument.manage' } as const
const MAX_LINES = 200
const accountOf = (r: Pick<InstrumentSlipRow, 'cashbox_id' | 'bank_account_id'>) => ({
  cashboxId: r.cashbox_id,
  bankAccountId: r.bank_account_id,
})
const nameOf = (i: Pick<InstrumentRow, 'kind' | 'serial_no'>) => `${KIND_LABEL[i.kind]} ${i.serial_no}`
const ruleOf = (s: Pick<InstrumentSlipRow, 'direction' | 'type'>) => slipRule(s.direction, s.type)!
/** Verilen senet hesaba bağlı değildir. */
const accountNeed = (rule: SlipRule, kind: InstrumentKind) =>
  rule.account === 'drawn' && kind === 'note' ? 'none' : rule.account

/** Defter açıklamalarında işlemin adı */
const ACTION: Record<SlipType, string> = translated({
  receive: 'alındı',
  issue: 'verildi',
  endorse: 'ciro edildi',
  to_collection: 'tahsile verildi',
  to_guarantee: 'teminata verildi',
  collected: 'tahsil edildi',
  bounced: 'karşılıksız çıktı',
  return: 'iade edildi',
  to_portfolio: 'portföye geri alındı',
})
const actionOf = (s: Pick<InstrumentSlipRow, 'direction' | 'type'>) =>
  s.type === 'collected' && s.direction === 'issued' ? __('ödendi') : ACTION[s.type]

// --- Okuma --------------------------------------------------------------------------------------

/** Kayıt kuralı: görünmeyen kasanın bordrosu bulunamadı sayılır. */
async function load(deps: FinanceDeps, ctx: Omit<HandlerContext, 'publish'>, id: string, lock = false): Promise<InstrumentSlipRow> {
  const r = lock ? await deps.t.instrumentSlips.lockForUpdate({ id }) : await deps.t.instrumentSlips.findOne({ id })
  if (!r || (r.cashbox_id && (await hiddenCashboxes(deps, ctx)).has(r.cashbox_id)))
    throw new NotFoundError(__('Çek/senet bordrosu bulunamadı.'))
  return r
}
async function loadDraft(deps: FinanceDeps, ctx: Ctx, id: string): Promise<InstrumentSlipRow> {
  const r = await load(deps, ctx, id, true)
  if (r.status !== 'draft') throw new ConflictError(__('Kesinleşmiş bordro değiştirilemez; iptal edip yeniden girin.'))
  return r
}

/** Bordroların evrakı, vadesi yakın olan önce. */
async function instrumentsOf(
  deps: FinanceDeps,
  slipIds: readonly string[]
): Promise<ReadonlyMap<string, InstrumentRow[]>> {
  const lines = slipIds.length ? await deps.t.instrumentSlipLines.select({ where: { slip_id: { in: slipIds } } }) : []
  const ids = [...new Set(lines.map((l) => l.instrument_id))]
  const rows = ids.length
    ? await deps.t.instruments.select({
        where: { id: { in: ids } },
        orderBy: [
          ['due_date', 'asc'],
          ['serial_no', 'asc'],
        ],
      })
    : []
  const bySlip = Map.groupBy(lines, (l) => l.slip_id)
  return new Map(
    slipIds.map((id) => {
      const own = new Set(bySlip.get(id)?.map((l) => l.instrument_id))
      return [id, rows.filter((r) => own.has(r.id))]
    })
  )
}

async function toSlips(deps: FinanceDeps, rows: readonly InstrumentSlipRow[]): Promise<InstrumentSlipDto[]> {
  const [instruments, partners, account] = await Promise.all([
    instrumentsOf(
      deps,
      rows.map((r) => r.id)
    ),
    partnerNames(
      deps,
      rows.flatMap((r) => r.partner_id ?? [])
    ),
    accountNames(deps),
  ])
  return rows.map((r) => {
    const list = instruments.get(r.id)!
    return {
      id: r.id,
      number: r.number ?? '',
      direction: r.direction,
      kind: r.kind,
      type: r.type,
      status: r.status,
      date: r.date,
      partnerId: r.partner_id,
      partnerName: partners.get(r.partner_id ?? '')?.name ?? '',
      cashboxId: r.cashbox_id,
      bankAccountId: r.bank_account_id,
      accountName: account(accountOf(r)),
      currencyCode: r.currency_code,
      count: list.length,
      total: list
        .reduce((s, i) => s.add(Money.parse(i.amount, r.currency_code)), Money.zero(r.currency_code))
        .toDecimalString(),
      notes: r.notes,
      cancelReason: r.cancel_reason,
      version: r.version,
    }
  })
}

const entriesOf = (deps: FinanceDeps, slipId: string): Promise<LedgerRow[]> =>
  deps.t.ledger.select({ where: { doc_id: slipId, doc_type: { in: ['instrument', 'instrument_return'] } } })

async function detail(deps: FinanceDeps, r: InstrumentSlipRow): Promise<InstrumentSlipDetailDto> {
  const own = (await instrumentsOf(deps, [r.id])).get(r.id)!
  const choosing = r.status === 'draft' && !isEntrySlip(r.type)
  const candidates = choosing
    ? (
        await deps.t.instruments.select({
          where: {
            direction: r.direction,
            kind: r.kind,
            currency_code: r.currency_code,
            state: { in: ruleOf(r).from },
          },
          orderBy: [
            ['due_date', 'asc'],
            ['serial_no', 'asc'],
          ],
        })
      ).filter((i) => !problemOf(r, i))
    : []
  const matches = new Map(
    (await Promise.all((await entriesOf(deps, r.id)).map((e) => matchesOfEntry(deps, e.id))))
      .flat()
      .map((m) => [m.id, m])
  )
  const [[dto], instruments, options, settlements] = await Promise.all([
    toSlips(deps, [r]),
    toInstruments(deps, own),
    toInstruments(deps, candidates),
    toSettlements(deps, [...matches.values()]),
  ])
  return { ...dto!, instruments, candidates: options, settlements }
}
const reload = async (deps: FinanceDeps, id: string) => detail(deps, (await deps.t.instrumentSlips.findOne({ id }))!)

// --- Kurallar -----------------------------------------------------------------------------------

/** Kayıtlı evrak bu bordroyla taşınamıyorsa nedeni. */
function problemOf(s: InstrumentSlipRow, i: InstrumentRow): string | undefined {
  const rule = ruleOf(s)
  if (i.direction !== s.direction || i.kind !== s.kind) return __('bordronun türüyle uyuşmuyor')
  if (i.currency_code !== s.currency_code) return `para birimi ${i.currency_code}, bordro ${s.currency_code}`
  if (!rule.from.includes(i.state)) return __('durumu "{state}"; bu işlem yapılamaz', { state: STATE_LABEL[i.state] })
  if (rule.partner === 'owner' && i.partner_id !== s.partner_id) return __('bordronun carisine ait değil')
  if (rule.partner === 'other' && i.partner_id === s.partner_id)
    return __('evrakı veren cariye ciro edilemez; iade bordrosu kullanın')
  if (rule.account === 'money' && i.bank_account_id && i.bank_account_id !== s.bank_account_id)
    return i.direction === 'issued' ? __('başka banka hesabından keşide edilmiş') : __('başka banka hesabında bekliyor')
  if (i.state_date > s.date) return `son hareketi ${i.state_date.split('-').reverse().join('.')}; bordro daha eski tarihli`
  return undefined
}
function requireMovable(s: InstrumentSlipRow, rows: readonly InstrumentRow[]): void {
  const problems = rows.flatMap((i) => {
    const problem = problemOf(s, i)
    return problem ? [`${nameOf(i)}: ${problem}`] : []
  })
  if (problems.length) throw new DomainError(__('Bordro işlenemez. {problems}.', { problems: problems.slice(0, 5).join('; ') }))
}

/** İş kuralı 10: aynı evrak ikinci kez kaydedilemez. */
async function requireUnique(deps: FinanceDeps, key: string, ownId?: string): Promise<void> {
  const same = await deps.t.instruments.findOne({ duplicate_key: key })
  if (same && same.id !== ownId)
    failOn([
      {
        path: 'serialNo',
        message: __('bu numara kayıtlı ({state}, vade {reverse})', { state: STATE_LABEL[same.state], reverse: same.due_date.split('-').reverse().join('.') }),
      },
    ])
}

// --- Girdi --------------------------------------------------------------------------------------

function readSlip(r: InputReader): InstrumentSlipInput {
  const out: Record<string, unknown> = {}
  const put = (key: string, value: unknown) => {
    if (value !== undefined) out[key] = value
  }
  put('date', readDate(r, 'date'))
  for (const key of ['partnerId', 'cashboxId', 'bankAccountId']) put(key, readId(r, key))
  put('currencyCode', r.text('currencyCode', { pattern: /^[A-Z]{3}$/ }) || undefined)
  put('notes', r.text('notes', { max: 2000 }))
  return out
}

function readInstrument(r: InputReader): InstrumentInput {
  const taxNo = r.text('drawerTaxNo', { max: 11 }) || undefined
  if (taxNo && !isValidVkn(taxNo) && !isValidTckn(taxNo))
    r.issues.push({ path: 'drawerTaxNo', message: __('geçersiz VKN ya da TCKN') })
  const optional = {
    drawerName: r.text('drawerName', { max: 200 }),
    drawerTaxNo: taxNo,
    bankId: readId(r, 'bankId'),
    branch: r.text('branch', { max: 80 }),
    accountNo: r.text('accountNo', { max: 40 }),
    issuePlace: r.text('issuePlace', { max: 80 }),
    qrData: r.text('qrData', { max: 1000 }),
    notes: r.text('notes', { max: 500 }),
  }
  return {
    serialNo: normalizeSerial(r.text('serialNo', { required: true, max: 40 }) ?? ''),
    dueDate: r.text('dueDate', { required: true, pattern: DATE, patternMessage: __('YYYY-AA-GG') }) ?? '',
    amount: readAmount(r, 'amount'),
    ...Object.fromEntries(Object.entries(optional).filter(([, v]) => v !== undefined)),
  }
}

/** Bordro başlığını denetler: cari, hesap ve para birimi işlemin istediği gibi olmalıdır. */
async function resolve(
  deps: FinanceDeps,
  ctx: Ctx,
  slip: Pick<InstrumentSlipRow, 'direction' | 'kind' | 'type'>,
  input: InstrumentSlipInput
) {
  const rule = ruleOf(slip)
  const need = accountNeed(rule, slip.kind)
  const issues: InputIssue[] = []
  if (rule.partner === 'none') {
    if (input.partnerId) issues.push({ path: 'partnerId', message: __('bu işlemde cari verilmez') })
  } else if (!input.partnerId) issues.push({ path: 'partnerId', message: __('zorunlu') })
  else if (!(await deps.partners.get(input.partnerId))) issues.push({ path: 'partnerId', message: __('cari bulunamadı') })
  let account: Account | undefined
  if (need === 'none') {
    if (input.cashboxId || input.bankAccountId)
      issues.push({ path: 'account', message: __('bu işlemde kasa ya da banka hesabı verilmez') })
  } else {
    account = !!input.cashboxId === !!input.bankAccountId ? undefined : await findAccount(deps, ctx, input)
    if (!account)
      issues.push({ path: 'account', message: need === 'money' ? __('bir kasa ya da banka hesabı seçin') : __('bir banka hesabı seçin') })
    else if (!account.isActive) issues.push({ path: 'account', message: __('pasif hesap seçilemez') })
    else if (account.kind === 'cashbox' ? need !== 'money' : account.type !== 'current')
      issues.push({ path: 'account', message: __('vadesiz banka hesabı seçin') })
  }
  const currency = account?.currency ?? input.currencyCode ?? LOCAL_CURRENCY
  if (!account && !(await deps.refs.currencies()).includes(currency))
    issues.push({ path: 'currencyCode', message: __('para birimi tanımlı değil') })
  failOn(issues)
  return {
    date: input.date ?? today(ctx),
    partner_id: input.partnerId ?? null,
    cashbox_id: input.cashboxId ?? null,
    bank_account_id: input.bankAccountId ?? null,
    currency_code: currency,
    notes: input.notes ?? '',
  }
}

/** Alış ya da veriş bordrosundaki yeni evrakın kart alanları. */
async function resolveInstrument(
  deps: FinanceDeps,
  s: InstrumentSlipRow,
  input: InstrumentInput,
  ownId?: string
): Promise<Omit<InstrumentRow, 'id' | 'company_id' | 'created_by' | 'version' | 'created_at' | 'updated_at'>> {
  const issues: InputIssue[] = []
  const amount = Money.parse(input.amount, s.currency_code)
  if (amount.isZero()) issues.push({ path: 'amount', message: __('sıfırdan büyük olmalı') })
  const received = s.direction === 'received'
  const cheque = s.kind === 'cheque'
  if (received && cheque) {
    if (!input.bankId) issues.push({ path: 'bankId', message: __('zorunlu') })
    else if (!(await deps.refs.banks()).some((b) => b.id === input.bankId))
      issues.push({ path: 'bankId', message: __('banka bulunamadı') })
  }
  failOn(issues)
  const account = s.bank_account_id ? await deps.t.bankAccounts.findOne({ id: s.bank_account_id }) : undefined
  // Verilen çekin bankası, şubesi ve hesabı keşide edildiği hesabındır; senette banka yoktur.
  const drawn = !cheque
    ? { bank_id: null, branch: '', account_no: '' }
    : received
      ? { bank_id: input.bankId!, branch: input.branch ?? '', account_no: input.accountNo ?? '' }
      : { bank_id: account!.bank_id, branch: account!.branch, account_no: account!.account_no }
  const key = duplicateKey({
    direction: s.direction,
    kind: s.kind,
    serialNo: input.serialNo,
    bankId: drawn.bank_id,
    bankAccountId: s.bank_account_id,
    partnerId: s.partner_id!,
  })
  await requireUnique(deps, key, ownId)
  return {
    kind: s.kind,
    direction: s.direction,
    state: 'draft',
    state_date: s.date,
    serial_no: input.serialNo,
    drawer_name: received ? input.drawerName || ((await deps.partners.get(s.partner_id!))?.name ?? '') : '',
    drawer_tax_no: received ? (input.drawerTaxNo ?? '') : '',
    ...drawn,
    qr_data: cheque ? (input.qrData ?? '') : '',
    due_date: input.dueDate,
    issue_place: input.issuePlace ?? '',
    currency_code: s.currency_code,
    amount: amount.toDecimalString(),
    // Kur ve yerel tutar kesinleşmede, bordro tarihiyle yazılır
    rate: '1',
    amount_local: '0.00',
    partner_id: s.partner_id!,
    endorsed_to_partner_id: null,
    bank_account_id: s.bank_account_id,
    notes: input.notes ?? '',
    duplicate_key: key,
  }
}

const addLine = (deps: FinanceDeps, ctx: Ctx, slipId: string, instrumentId: string) =>
  deps.t.instrumentSlipLines.insert({
    id: ctx.newId(),
    company_id: ctx.companyId!,
    slip_id: slipId,
    instrument_id: instrumentId,
  })

async function addInstrument(deps: FinanceDeps, ctx: Ctx, s: InstrumentSlipRow, input: InstrumentInput) {
  if ((await deps.t.instrumentSlipLines.count({ slip_id: s.id })) >= MAX_LINES)
    throw new DomainError(__('Bir bordroda en çok {MAX_LINES} evrak olabilir.', { MAX_LINES }))
  const now = ctx.now().toISOString()
  const id = ctx.newId()
  await deps.t.instruments.insert({
    id,
    company_id: ctx.companyId!,
    ...(await resolveInstrument(deps, s, input)),
    created_by: ctx.principal?.userId ?? null,
    version: 1,
    created_at: now,
    updated_at: now,
  })
  await addLine(deps, ctx, s.id, id)
}

async function setInstruments(deps: FinanceDeps, ctx: Ctx, s: InstrumentSlipRow, ids: readonly string[]) {
  const rows = ids.length ? await deps.t.instruments.select({ where: { id: { in: ids } } }) : []
  if (rows.length !== ids.length) throw new NotFoundError(__('Seçilen çek/senet bulunamadı.'))
  requireMovable(s, rows)
  await deps.t.instrumentSlipLines.delete({ slip_id: s.id })
  for (const id of ids) await addLine(deps, ctx, s.id, id)
}

/** Taslağın evrakı değişince bordronun sürümü artar; iki kullanıcı birbirinin satırını ezmez. */
const touch = (deps: FinanceDeps, ctx: Ctx, ref: Ref) =>
  deps.t.instrumentSlips.updateVersioned({ id: ref.id }, ref.version, { updated_at: ctx.now().toISOString() })

// --- Kesinleştirme ------------------------------------------------------------------------------

/** Evrakın durumla birlikte değişen alanları; iptalde önceki hareketten yeniden kurulur. */
function placeOf(
  i: InstrumentRow,
  state: InstrumentState,
  at: Pick<InstrumentMoveRow, 'partner_id' | 'bank_account_id'>
): Partial<InstrumentRow> {
  const inBank = state === 'bank_collection' || state === 'bank_guarantee'
  return {
    state,
    endorsed_to_partner_id: state === 'endorsed' ? at.partner_id : null,
    ...(i.direction === 'received' ? { bank_account_id: inBank ? at.bank_account_id : null } : {}),
  }
}

async function writeLedger(
  deps: FinanceDeps,
  ctx: Ctx,
  s: InstrumentSlipRow,
  i: InstrumentRow,
  endorsee: string | null,
  autoReconcile: boolean
): Promise<void> {
  for (const effect of partnerEffects(i.direction, i.state, ruleOf(s).to)) {
    const debit = effect.side === 'debit'
    const entry: LedgerRow = {
      id: ctx.newId(),
      company_id: ctx.companyId!,
      partner_id: effect.who === 'owner' ? i.partner_id : endorsee!,
      date: s.date,
      // Geri yazılan borcun vadesi evrakın vadesidir; vadesinden önce iade edilen evrakta bordro tarihi.
      due_date: effect.settles || i.due_date < s.date ? i.due_date : s.date,
      doc_type: effect.settles ? 'instrument' : 'instrument_return',
      doc_id: s.id,
      doc_no: s.number!,
      description: sourceText('{nameOf} {actionOf} · vade {reverse}', { nameOf: nameOf(i), actionOf: actionOf(s), reverse: i.due_date.split('-').reverse().join('.') }),
      debit: debit ? i.amount_local : '0.00',
      credit: debit ? '0.00' : i.amount_local,
      currency_code: i.currency_code,
      amount_currency: i.amount,
      rate: i.rate,
      residual: i.amount,
      is_opening: 0,
      instrument_id: i.id,
      created_at: ctx.now().toISOString(),
    }
    const earlier = await deps.t.ledger.select({
      where: {
        instrument_id: i.id,
        partner_id: entry.partner_id,
        doc_type: { in: ['instrument', 'instrument_return'] },
      },
      orderBy: [['created_at', 'asc']],
    })
    await deps.t.ledger.insert(entry)
    // Evrakın kendi kapanmamış karşı kaydı varsa önce onunla kapanır, kalanı FIFO ile dağıtılır.
    await settleAgainst(deps, ctx, entry, earlier)
    if (isSettling(entry.doc_type) && autoReconcile)
      await settleFifo(deps, ctx, (await deps.t.ledger.findOne({ id: entry.id }))!)
  }
}

async function postSlip(deps: FinanceDeps, ctx: HandlerContext, draft: InstrumentSlipRow, version: number) {
  await ctx.extensions.require(CanPostOnDate, {
    date: draft.date,
    documentType: 'instrument_slip',
    documentId: draft.id,
  })
  const rule = ruleOf(draft)
  const account =
    accountNeed(rule, draft.kind) === 'none' ? undefined : await findAccount(deps, ctx, accountOf(draft), true)
  if (accountNeed(rule, draft.kind) !== 'none' && !account)
    throw new NotFoundError(__('Kasa veya banka hesabı bulunamadı.'))
  if (account && !account.isActive) throw new DomainError(__('{name} hesabı pasif; bordro kesinleştirilemez.', { name: account.name }))
  const listed = (await instrumentsOf(deps, [draft.id])).get(draft.id)!
  if (!listed.length) throw new DomainError(__('Bordroda çek ya da senet yok.'))
  const rows: InstrumentRow[] = []
  for (const { id } of listed) rows.push((await deps.t.instruments.lockForUpdate({ id }))!)
  requireMovable(draft, rows)

  const now = ctx.now().toISOString()
  const number = await ctx.sequences.next(INSTRUMENT_SLIP_SEQUENCE.code, { date: draft.date })
  await deps.t.instrumentSlips.updateVersioned({ id: draft.id }, version, {
    number,
    status: 'posted',
    posted_at: now,
    posted_by: ctx.principal?.userId ?? null,
    updated_at: now,
  })
  const s: InstrumentSlipRow = { ...draft, number, status: 'posted' }
  const settings = await loadSettings(deps)
  const moved: Array<{ i: InstrumentRow; endorsee: string | null }> = []
  for (const row of rows) {
    // Kur alışta/verişte sabitlenir (ADR-0021, "Kur").
    const value = isEntrySlip(s.type)
      ? await localAmount(deps, Money.parse(row.amount, row.currency_code), s.date)
      : { rate: row.rate, local: row.amount_local }
    const i = { ...row, rate: value.rate, amount_local: value.local }
    const endorsee = rule.to === 'endorsed' ? s.partner_id : i.endorsed_to_partner_id
    moved.push({ i, endorsee })
    await writeLedger(deps, ctx, s, i, endorsee, settings.autoReconcile)
    if (rule.to === 'paid')
      await addMove(deps, ctx, account!, {
        direction: i.direction === 'received' ? 'in' : 'out',
        amount: Money.parse(i.amount, i.currency_code),
        local: i.amount_local,
        date: s.date,
        docType: 'instrument',
        docId: s.id,
        docNo: number,
        description: `${nameOf(i)} ${actionOf(s)}`,
      })
    const move: InstrumentMoveRow = {
      id: ctx.newId(),
      company_id: ctx.companyId!,
      instrument_id: i.id,
      slip_id: s.id,
      sequence: ((await movesOfInstrument(deps, i.id)).at(-1)?.sequence ?? 0) + 1,
      date: s.date,
      from_state: i.state,
      to_state: rule.to,
      // Hareketin karşı tarafı: ciroda ve cirodan dönüşte ciro edilen cari
      partner_id: s.partner_id ?? endorsee,
      cashbox_id: s.cashbox_id,
      bank_account_id: s.bank_account_id,
      note: s.notes,
      cancelled_at: '',
      created_at: now,
    }
    await deps.t.instrumentMoves.insert(move)
    await deps.t.instruments.updateVersioned({ id: i.id }, i.version, {
      ...placeOf(i, rule.to, move),
      state_date: s.date,
      rate: i.rate,
      amount_local: i.amount_local,
      ...(isReleased(rule.to) ? { duplicate_key: null } : {}),
      updated_at: now,
    })
    await ctx.activity.note(INSTRUMENT_RESOURCE, i.id, `${nameOf(i)} ${actionOf(s)}: ${number}.`)
  }
  if (rule.to === 'bounced' && s.direction === 'received')
    await onBounced(
      deps,
      ctx,
      s,
      moved.map((m) => m.i),
      settings
    )
  ctx.publish(InstrumentSlipPostedV1, {
    slipId: s.id,
    slipNo: number,
    direction: s.direction,
    kind: s.kind,
    type: s.type,
    date: s.date,
    cashboxId: s.cashbox_id,
    bankAccountId: s.bank_account_id,
    currencyCode: s.currency_code,
    instruments: moved.map(({ i, endorsee }) => ({
      instrumentId: i.id,
      serialNo: i.serial_no,
      dueDate: i.due_date,
      fromState: i.state,
      toState: rule.to,
      partnerId: i.partner_id,
      endorsedToPartnerId: endorsee,
      rate: i.rate,
      amount: i.amount,
      amountLocal: i.amount_local,
    })),
  })
  ctx.audit.resource(INSTRUMENT_SLIP_RESOURCE, s.id, {
    status: { before: 'draft', after: 'posted' },
    number: { after: number },
  })
}

/** İş kuralı 10 ve 11: karşılıksız evrak finans sorumlusuna ve satış temsilcisine bildirilir; ayar açıksa cari bloke olur. */
async function onBounced(
  deps: FinanceDeps,
  ctx: Ctx,
  s: InstrumentSlipRow,
  rows: readonly InstrumentRow[],
  settings: { blockOnBounce: boolean; instrumentOwnerUserId: string | null }
) {
  for (const i of rows) {
    const partner = await deps.partners.get(i.partner_id)
    const users = [
      ...new Set([settings.instrumentOwnerUserId ?? i.created_by, partner?.salesRepUserId].flatMap((u) => u ?? [])),
    ]
    if (users.length)
      await ctx.notifications.notify(users, {
        kind: 'finance.instrument-bounced',
        title: sourceText('Karşılıksız {kind}: {name}', { kind: KIND_LABEL[i.kind].toLocaleLowerCase('tr'), name: partner?.name ?? '' }),
        body: `${i.serial_no} · ${i.amount} ${i.currency_code}`,
        link: instrumentLink(i),
        resource: instrumentResource(i.id),
      })
    if (settings.blockOnBounce && partner && partner.riskStatus !== 'blocked')
      try {
        await deps.partners.block(partner.id, sourceText('Karşılıksız evrak: {nameOf}, bordro {number}', { nameOf: nameOf(i), number: s.number }))
      } catch (error) {
        if (!(error instanceof AuthorizationError)) throw error
        throw new AuthorizationError(
          __('Karşılıksız bordrosu cariyi bloke ettiği için rolünüzde carinin risk durumunu değiştirme izni (contacts.partner.risk) de olmalı.'),
          { cause: error }
        )
      }
  }
}

// --- İptal --------------------------------------------------------------------------------------

async function cancelSlip(
  deps: FinanceDeps,
  ctx: HandlerContext,
  s: InstrumentSlipRow,
  input: Ref & { reason: string }
): Promise<void> {
  if (s.status !== 'posted') throw new ConflictError(__('Yalnızca kesinleşmiş bordro iptal edilebilir.'))
  await requireCancelDates(ctx, { date: s.date, type: 'instrument_slip', id: s.id })
  const now = ctx.now().toISOString()
  const date = reversalDate(ctx, s.date)
  const text = sourceText('Bordro {number} iptali: {reason}', { number: s.number, reason: input.reason })
  const rule = ruleOf(s)
  const rows = (await instrumentsOf(deps, [s.id])).get(s.id)!
  const account = rule.to === 'paid' ? await findAccount(deps, ctx, accountOf(s), true) : undefined
  if (rule.to === 'paid' && !account) throw new NotFoundError(__('Kasa veya banka hesabı bulunamadı.'))
  await deps.t.instrumentSlips.updateVersioned({ id: s.id }, input.version, {
    status: 'cancelled',
    cancel_reason: input.reason,
    cancelled_at: now,
    updated_at: now,
  })
  for (const { id } of rows) {
    const i = (await deps.t.instruments.lockForUpdate({ id }))!
    const live = (await movesOfInstrument(deps, id)).filter((m) => !m.cancelled_at)
    const last = live.at(-1)
    if (last?.slip_id !== s.id) {
      const later = last && (await deps.t.instrumentSlips.findOne({ id: last.slip_id }))
      throw new ConflictError(__('{nameOf} sonradan işlem görmüş; önce {number} bordrosunu iptal edin.', { nameOf: nameOf(i), number: later?.number ?? 'sonraki' }))
    }
    const previous = live.at(-2)
    const state = previous?.to_state ?? 'cancelled'
    const released = isReleased(state)
    let key = i.duplicate_key
    if (!released && !key) {
      key = duplicateKey({
        direction: i.direction,
        kind: i.kind,
        serialNo: i.serial_no,
        bankId: i.bank_id,
        bankAccountId: i.bank_account_id,
        partnerId: i.partner_id,
      })
      if (await deps.t.instruments.findOne({ duplicate_key: key }))
        throw new ConflictError(__('{nameOf} iade edildikten sonra yeniden kaydedilmiş; bu bordro iptal edilemez.', { nameOf: nameOf(i) }))
    }
    await deps.t.instrumentMoves.update({ id: last.id }, { cancelled_at: now })
    await deps.t.instruments.updateVersioned({ id }, i.version, {
      ...placeOf(i, state, previous ?? { partner_id: null, bank_account_id: null }),
      state_date: previous?.date ?? i.state_date,
      duplicate_key: released ? null : key,
      updated_at: now,
    })
    if (account)
      await addMove(deps, ctx, account, {
        direction: i.direction === 'received' ? 'out' : 'in',
        amount: Money.parse(i.amount, i.currency_code),
        local: i.amount_local,
        date,
        docType: 'instrument_cancel',
        docId: s.id,
        docNo: s.number!,
        description: `${nameOf(i)} · ${text}`,
      })
    await ctx.activity.note(INSTRUMENT_RESOURCE, id, `${text}.`)
  }
  for (const entry of await entriesOf(deps, s.id))
    await reverseEntry(deps, ctx, entry, { doc_type: 'instrument_cancel', date, description: text })
  await releaseBankLines(deps, ctx, s.id)
  ctx.publish(InstrumentSlipCancelledV1, {
    slipId: s.id,
    slipNo: s.number!,
    type: s.type,
    date,
    reason: input.reason,
  })
  ctx.audit.resource(INSTRUMENT_SLIP_RESOURCE, s.id, {
    status: { before: 'posted', after: 'cancelled' },
    reason: { after: input.reason },
  })
}

// --- Sorgular -----------------------------------------------------------------------------------

export function instrumentSlipQueryHandlers(deps: FinanceDeps) {
  const page: QueryHandlerRegistration<InstrumentSlipFilter & { grid: PageRequest }, PageResult<InstrumentSlipDto>> = {
    query: PageInstrumentSlips,
    access: INSTRUMENT_READ,
    validate: validator((r) => {
      const status = (r.text('status') || undefined) as DocumentStatus | undefined
      if (status && !['draft', 'posted', 'cancelled'].includes(status))
        r.issues.push({ path: 'status', message: __('geçersiz') })
      return {
        ...(r.has('direction') ? { direction: readDirection(r) } : {}),
        ...(status ? { status } : {}),
        grid: readPageRequest(r),
      }
    }),
    async handle(input, ctx) {
      const found = await tablePage<InstrumentSlipRow>(
        deps.t.instrumentSlips,
        {
          views: {
            mine: async () => [{ id: { in: await ctx.activity.openedByMe(INSTRUMENT_SLIP_RESOURCE) } }],
            open: [{ status: 'draft' }],
          },
          where: {
            ...(input.direction ? { direction: input.direction } : {}),
            ...(input.status ? { status: input.status } : {}),
            cashbox_id: { notIn: [...(await hiddenCashboxes(deps, ctx))] },
          },
          orderBy: [
            ['date', 'desc'],
            ['created_at', 'desc'],
          ],
        },
        input.grid,
        { number: 'number', ...partnerSearch(deps), account: ({ term }) => accountSearch(deps, term) }
      )
      return { ...found, rows: await toSlips(deps, found.rows) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, InstrumentSlipDetailDto> = {
    query: GetInstrumentSlip,
    access: INSTRUMENT_READ,
    validate: validator((r) => ({ id: r.text('id', { required: true, pattern: ID }) ?? '' })),
    handle: async (input, ctx) => detail(deps, await load(deps, ctx, input.id)),
  }
  return [page, get]
}

// --- Komutlar -----------------------------------------------------------------------------------

export function instrumentSlipCommandHandlers(deps: FinanceDeps) {
  const create: CommandHandlerRegistration<CreateInstrumentSlipInput, InstrumentSlipDetailDto> = {
    command: CreateInstrumentSlip,
    access: MANAGE,
    validate: validator((r, input) => {
      const direction = readDirection(r)
      const kind = r.text('kind', { required: true }) as InstrumentKind
      if (kind && kind !== 'cheque' && kind !== 'note') r.issues.push({ path: 'kind', message: __('cheque veya note') })
      const type = r.text('type', { required: true }) as SlipType
      if (type && (!SLIP_TYPES.includes(type) || !['received', 'issued'].includes(direction) || !slipRule(direction, type)))
        r.issues.push({ path: 'type', message: __('geçersiz işlem') })
      const raw = (input as { instruments?: unknown } | null)?.instruments ?? []
      const instruments: InstrumentInput[] = []
      if (!Array.isArray(raw) || raw.length > MAX_LINES) r.issues.push({ path: 'instruments', message: __('liste olmalı') })
      else
        raw.forEach((item, n) => {
          const child = new InputReader(item)
          instruments.push(readInstrument(child))
          r.absorb(`instruments.${n}`, child)
        })
      const instrumentIds = r.list('instrumentIds', { pattern: ID, max: MAX_LINES })
      if (SLIP_TYPES.includes(type)) {
        if (isEntrySlip(type) && instrumentIds.length)
          r.issues.push({ path: 'instrumentIds', message: __('bu işlemde yeni evrak girilir') })
        if (!isEntrySlip(type) && instruments.length)
          r.issues.push({ path: 'instruments', message: __('bu işlemde kayıtlı evrak seçilir') })
      }
      return { ...readSlip(r), direction, kind, type, instruments, instrumentIds }
    }),
    async handle(input, ctx) {
      const now = ctx.now().toISOString()
      const { direction, kind, type } = input
      const slip: InstrumentSlipRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: null,
        direction,
        kind,
        type,
        status: 'draft',
        ...(await resolve(deps, ctx, { direction, kind, type }, input)),
        cancel_reason: '',
        posted_at: '',
        posted_by: null,
        cancelled_at: '',
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.t.instrumentSlips.insert(slip)
      for (const i of input.instruments ?? []) await addInstrument(deps, ctx, slip, i)
      if (input.instrumentIds?.length) await setInstruments(deps, ctx, slip, input.instrumentIds)
      ctx.audit.resource(INSTRUMENT_SLIP_RESOURCE, slip.id)
      return detail(deps, slip)
    },
  }
  const update: CommandHandlerRegistration<InstrumentSlipInput & Ref, InstrumentSlipDetailDto> = {
    command: UpdateInstrumentSlip,
    access: MANAGE,
    validate: validator((r) => ({ ...readSlip(r), ...readRef(r) })),
    async handle(input, ctx) {
      const before = await loadDraft(deps, ctx, input.id)
      const values = await resolve(deps, ctx, before, input)
      const s = { ...before, ...values }
      await deps.t.instrumentSlips.updateVersioned({ id: s.id }, input.version, {
        ...values,
        updated_at: ctx.now().toISOString(),
      })
      const rows = (await instrumentsOf(deps, [s.id])).get(s.id)!
      if (isEntrySlip(s.type)) for (const i of rows) await follow(ctx, before, s, i)
      else requireMovable(s, rows)
      ctx.audit.resource(INSTRUMENT_SLIP_RESOURCE, s.id)
      return reload(deps, s.id)
    },
  }
  /** Başlıktaki cari, hesap, para birimi ve tarih, bordrodaki yeni evrakın kartına da geçer. */
  async function follow(ctx: Ctx, before: InstrumentSlipRow, s: InstrumentSlipRow, i: InstrumentRow) {
    const previous = before.partner_id === s.partner_id ? undefined : await deps.partners.get(before.partner_id!)
    const values = await resolveInstrument(deps, s, {
      serialNo: i.serial_no,
      dueDate: i.due_date,
      amount: i.amount,
      // Keşideci elle yazılmadıysa bordronun carisidir.
      drawerName: i.drawer_name === previous?.name ? '' : i.drawer_name,
      drawerTaxNo: i.drawer_tax_no,
      ...(i.bank_id ? { bankId: i.bank_id } : {}),
      branch: i.branch,
      accountNo: i.account_no,
      issuePlace: i.issue_place,
      qrData: i.qr_data,
      notes: i.notes,
    }, i.id)
    await deps.t.instruments.updateVersioned({ id: i.id }, i.version, {
      ...values,
      updated_at: ctx.now().toISOString(),
    })
  }
  const entryDraft = async (ctx: Ctx, id: string) => {
    const s = await loadDraft(deps, ctx, id)
    if (!isEntrySlip(s.type)) throw new DomainError(__('Bu bordroda yeni evrak girilmez; kayıtlı evrak seçilir.'))
    return s
  }
  const lineOf = async (slipId: string, instrumentId: string) => {
    const line = await deps.t.instrumentSlipLines.findOne({ slip_id: slipId, instrument_id: instrumentId })
    if (!line) throw new NotFoundError(__('Evrak bu bordroda bulunamadı.'))
    return line
  }
  const save: CommandHandlerRegistration<
    Ref & { instrumentId?: string; instrument: InstrumentInput },
    InstrumentSlipDetailDto
  > = {
    command: SaveSlipInstrument,
    access: MANAGE,
    validate: validator((r) => {
      const child = r.nested('instrument')
      const instrument = readInstrument(child)
      r.absorb('instrument', child)
      const instrumentId = readId(r, 'instrumentId')
      return { ...readRef(r), instrument, ...(instrumentId ? { instrumentId } : {}) }
    }),
    async handle(input, ctx) {
      const s = await entryDraft(ctx, input.id)
      await touch(deps, ctx, input)
      if (input.instrumentId) {
        await lineOf(s.id, input.instrumentId)
        const i = (await deps.t.instruments.lockForUpdate({ id: input.instrumentId }))!
        await deps.t.instruments.updateVersioned({ id: i.id }, i.version, {
          ...(await resolveInstrument(deps, s, input.instrument, i.id)),
          updated_at: ctx.now().toISOString(),
        })
      } else await addInstrument(deps, ctx, s, input.instrument)
      ctx.audit.resource(INSTRUMENT_SLIP_RESOURCE, s.id)
      return reload(deps, s.id)
    },
  }
  const removeLine: CommandHandlerRegistration<Ref & { instrumentId: string }, InstrumentSlipDetailDto> = {
    command: RemoveSlipInstrument,
    access: MANAGE,
    validate: validator((r) => ({
      ...readRef(r),
      instrumentId: r.text('instrumentId', { required: true, pattern: ID }) ?? '',
    })),
    async handle(input, ctx) {
      const s = await entryDraft(ctx, input.id)
      const line = await lineOf(s.id, input.instrumentId)
      await touch(deps, ctx, input)
      await deps.t.instrumentSlipLines.delete({ id: line.id })
      await deps.t.instruments.delete({ id: line.instrument_id })
      ctx.audit.resource(INSTRUMENT_SLIP_RESOURCE, s.id)
      return reload(deps, s.id)
    },
  }
  const choose: CommandHandlerRegistration<Ref & { instrumentIds: readonly string[] }, InstrumentSlipDetailDto> = {
    command: SetSlipInstruments,
    access: MANAGE,
    validate: validator((r) => ({
      ...readRef(r),
      instrumentIds: r.list('instrumentIds', { pattern: ID, max: MAX_LINES }),
    })),
    async handle(input, ctx) {
      const s = await loadDraft(deps, ctx, input.id)
      if (isEntrySlip(s.type)) throw new DomainError(__('Alış ve veriş bordrosunda kayıtlı evrak seçilmez.'))
      await touch(deps, ctx, input)
      await setInstruments(deps, ctx, s, input.instrumentIds)
      ctx.audit.resource(INSTRUMENT_SLIP_RESOURCE, s.id)
      return reload(deps, s.id)
    },
  }
  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteInstrumentSlip,
    access: MANAGE,
    validate: validator((r) => ({ id: r.text('id', { required: true, pattern: ID }) ?? '' })),
    async handle(input, ctx) {
      const s = await load(deps, ctx, input.id, true)
      if (s.status !== 'draft')
        throw new ConflictError(__('Yalnızca taslak bordro silinebilir; kesinleşmiş bordro iptal edilir.'))
      const rows = (await instrumentsOf(deps, [s.id])).get(s.id)!
      await deps.t.instrumentSlipLines.delete({ slip_id: s.id })
      if (isEntrySlip(s.type)) for (const i of rows) await deps.t.instruments.delete({ id: i.id })
      await deps.t.instrumentSlips.delete({ id: s.id })
      ctx.audit.resource(INSTRUMENT_SLIP_RESOURCE, s.id, { status: { before: 'draft' } })
    },
  }
  const post: CommandHandlerRegistration<Ref, InstrumentSlipDetailDto> = {
    command: PostInstrumentSlip,
    access: MANAGE,
    validate: validator(readRef),
    async handle(input, ctx) {
      const s = await load(deps, ctx, input.id, true)
      if (s.status !== 'draft') throw new ConflictError(__('Yalnızca taslak bordro kesinleştirilebilir.'))
      await postSlip(deps, ctx, s, input.version)
      return reload(deps, s.id)
    },
  }
  const cancel: CommandHandlerRegistration<Ref & { reason: string }, InstrumentSlipDetailDto> = {
    command: CancelInstrumentSlip,
    access: MANAGE,
    validate: validator((r) => ({ ...readRef(r), reason: r.text('reason', { required: true, max: 500 }) ?? '' })),
    async handle(input, ctx) {
      await cancelSlip(deps, ctx, await load(deps, ctx, input.id, true), input)
      return reload(deps, input.id)
    },
  }
  return [create, update, save, removeLine, choose, remove, post, cancel]
}
