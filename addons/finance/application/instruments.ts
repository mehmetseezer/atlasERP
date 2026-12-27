/**
 * Çek ve senet kartı: portföy, verilen evrak, kart ve hareketleri, risk ve vade raporu (Modül Kitapçığı
 * finance, iş kuralları 10 ve 11). Evrakı yalnızca bordro değiştirir (instrument-slips.ts).
 */
import { Money, NotFoundError, __, translated } from '@atlas/kernel'
import {
  ID,
  InputReader,
  readPageRequest,
  tablePage,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type TableFilter,
} from '@atlas/sdk'
import {
  ExportInstruments,
  GetInstrument,
  GetInstrumentMaturity,
  ListInstrumentPartners,
  PageInstruments,
  type InstrumentDetailDto,
  type InstrumentDto,
  type InstrumentFilter,
  type InstrumentMaturityDto,
} from '../contracts/index.ts'
import { daysBetween } from '../domain/aging.ts'
import {
  HELD_STATES,
  INSTRUMENT_STATES,
  nextSlips,
  type InstrumentDirection,
  type InstrumentKind,
  type InstrumentState,
} from '../domain/instrument.ts'
import { accountNames } from './accounts.ts'
import { INSTRUMENT_RESOURCE, LOCAL_CURRENCY, today, type FinanceDeps } from './deps.ts'
import { readId, validator } from './documents.ts'
import { partnerNames, partnerSearch } from './invoices.ts'
import type { InstrumentMoveRow, InstrumentRow, InstrumentSlipRow } from './rows.ts'
import { loadSettings } from './settings.ts'

export const INSTRUMENT_READ = { permission: 'finance.instrument.read' } as const
export const KIND_LABEL: Record<InstrumentKind, string> = translated({ cheque: 'Çek', note: 'Senet' })
export const STATE_LABEL: Record<InstrumentState, string> = translated({
  draft: 'Taslak bordroda',
  portfolio: 'Portföyde',
  bank_collection: 'Tahsilde',
  bank_guarantee: 'Teminatta',
  endorsed: 'Ciro edildi',
  issued: 'Verildi',
  paid: 'Ödendi',
  bounced: 'Karşılıksız',
  returned: 'İade edildi',
  cancelled: 'İptal',
})
/** Kesinleşmiş alış ya da veriş bordrosu olmayan evrak listede görünmez. */
const UNLISTED: readonly InstrumentState[] = ['draft', 'cancelled']

const local = (text: string) => Money.parse(text, LOCAL_CURRENCY)

// --- Okuma --------------------------------------------------------------------------------------

/** Evrak satırlarını cari, banka ve hesap adlarıyla döner. */
export async function toInstruments(deps: FinanceDeps, rows: readonly InstrumentRow[]): Promise<InstrumentDto[]> {
  if (!rows.length) return []
  const ids = [...new Set(rows.flatMap((r) => [r.partner_id, r.endorsed_to_partner_id ?? []].flat()))]
  const [partners, banks, account] = await Promise.all([
    partnerNames(deps, ids),
    deps.refs.banks(),
    accountNames(deps),
  ])
  const bank = new Map(banks.map((b) => [b.id, b.name]))
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    direction: r.direction,
    state: r.state,
    stateDate: r.state_date,
    serialNo: r.serial_no,
    drawerName: r.drawer_name,
    bankId: r.bank_id,
    bankName: bank.get(r.bank_id ?? '') ?? '',
    branch: r.branch,
    dueDate: r.due_date,
    issuePlace: r.issue_place,
    currencyCode: r.currency_code,
    amount: r.amount,
    rate: r.rate,
    amountLocal: r.amount_local,
    partnerId: r.partner_id,
    partnerCode: partners.get(r.partner_id)?.code ?? '',
    partnerName: partners.get(r.partner_id)?.name ?? '',
    endorsedToPartnerId: r.endorsed_to_partner_id,
    endorsedToName: partners.get(r.endorsed_to_partner_id ?? '')?.name ?? '',
    bankAccountId: r.bank_account_id,
    bankAccountName: account({ bankAccountId: r.bank_account_id }),
    notes: r.notes,
    version: r.version,
  }))
}

export const movesOfInstrument = (deps: FinanceDeps, id: string): Promise<InstrumentMoveRow[]> =>
  deps.t.instrumentMoves.find({ instrument_id: id }, { orderBy: [['sequence', 'asc']] })

async function detail(deps: FinanceDeps, r: InstrumentRow): Promise<InstrumentDetailDto> {
  const moves = await movesOfInstrument(deps, r.id)
  const slips = new Map<string, InstrumentSlipRow>()
  if (moves.length)
    for (const s of await deps.t.instrumentSlips.select({ where: { id: { in: moves.map((m) => m.slip_id) } } }))
      slips.set(s.id, s)
  const [[dto], partners, account] = await Promise.all([
    toInstruments(deps, [r]),
    partnerNames(
      deps,
      moves.flatMap((m) => m.partner_id ?? [])
    ),
    accountNames(deps),
  ])
  return {
    ...dto!,
    drawerTaxNo: r.drawer_tax_no,
    accountNo: r.account_no,
    qrData: r.qr_data,
    moves: moves.map((m) => ({
      id: m.id,
      date: m.date,
      fromState: m.from_state,
      toState: m.to_state,
      slipId: m.slip_id,
      slipNo: slips.get(m.slip_id)?.number ?? '',
      slipType: slips.get(m.slip_id)!.type,
      partnerName: partners.get(m.partner_id ?? '')?.name ?? '',
      accountName: account({ cashboxId: m.cashbox_id, bankAccountId: m.bank_account_id }),
      cancelled: m.cancelled_at !== '',
    })),
    nextSlips: nextSlips(r.direction, r.state),
  }
}

// --- Risk (iş kuralı 11) ------------------------------------------------------------------------

/**
 * Carinin risk sayılan evrakı, yerel para: elimizdeki ve bankadaki evrak tahsil edilene kadar, ciro edilen
 * vadesine kadar sayılır (ADR-0021). Ayar kapalıysa sıfırdır.
 */
export async function instrumentRisk(deps: FinanceDeps, partnerId: string, date: string): Promise<Money> {
  const zero = Money.zero(LOCAL_CURRENCY)
  if (!(await loadSettings(deps)).instrumentsInRisk) return zero
  const rows = await deps.t.instruments.select({
    where: { partner_id: partnerId, direction: 'received', state: { in: [...HELD_STATES, 'endorsed'] } },
  })
  return rows
    .filter((r) => r.state !== 'endorsed' || r.due_date >= date)
    .reduce((sum, r) => sum.add(local(r.amount_local)), zero)
}

// --- Vade raporu --------------------------------------------------------------------------------

const BUCKETS = ['overdue', 'd7', 'd30', 'd60', 'd90', 'later'] as const
type Bucket = (typeof BUCKETS)[number]
/** Vadesi bugün olan evrak gecikmiş sayılmaz. */
export function maturityBucket(due: string, asOf: string): Bucket {
  const days = daysBetween(asOf, due)
  if (days < 0) return 'overdue'
  return days <= 7 ? 'd7' : days <= 30 ? 'd30' : days <= 60 ? 'd60' : days <= 90 ? 'd90' : 'later'
}

async function maturity(deps: FinanceDeps, asOf: string): Promise<InstrumentMaturityDto> {
  const open: readonly InstrumentState[] = [...HELD_STATES, 'endorsed', 'issued', 'bounced']
  const rows = await deps.t.instruments.select({ where: { state: { in: open } } })
  const total = (list: readonly InstrumentRow[]) => ({
    count: list.length,
    amount: list.reduce((s, r) => s.add(local(r.amount_local)), Money.zero(LOCAL_CURRENCY)).toDecimalString(),
  })
  const inBucket = (key: Bucket, held: (r: InstrumentRow) => boolean) =>
    total(rows.filter((r) => held(r) && maturityBucket(r.due_date, asOf) === key))
  return {
    asOf,
    states: (['received', 'issued'] as const).flatMap((direction) =>
      open.flatMap((state) => {
        const list = rows.filter((r) => r.direction === direction && r.state === state)
        return list.length ? [{ direction, state, ...total(list) }] : []
      })
    ),
    buckets: BUCKETS.map((key) => ({
      key,
      receivable: inBucket(key, (r) => HELD_STATES.includes(r.state)),
      payable: inBucket(key, (r) => r.state === 'issued'),
    })),
  }
}

// --- Sorgular -----------------------------------------------------------------------------------

export function readDirection(r: InputReader): InstrumentDirection {
  const d = r.text('direction', { required: true })
  if (d && d !== 'received' && d !== 'issued') r.issues.push({ path: 'direction', message: __('received veya issued') })
  return d as InstrumentDirection
}

export function instrumentQueryHandlers(deps: FinanceDeps) {
  const filter = validator((r): InstrumentFilter => {
    const state = (r.text('state') || undefined) as InstrumentState | undefined
    if (state && !INSTRUMENT_STATES.includes(state)) r.issues.push({ path: 'state', message: __('geçersiz') })
    const partnerId = readId(r, 'partnerId')
    return {
      direction: readDirection(r),
      ...(state ? { state } : {}),
      ...(partnerId ? { partnerId } : {}),
      ...(r.bool('overdue') ? { overdue: true } : {}),
    }
  })
  const whereOf = (f: InstrumentFilter, date: string): TableFilter<InstrumentRow> => ({
    direction: f.direction,
    state: f.overdue ? { in: [...HELD_STATES, 'issued'] } : (f.state ?? { notIn: UNLISTED }),
    ...(f.overdue ? { due_date: { before: date } } : {}),
    ...(f.partnerId ? { partner_id: f.partnerId } : {}),
  })
  const orderBy = [
    ['due_date', 'asc'],
    ['serial_no', 'asc'],
  ] as const

  const page: QueryHandlerRegistration<InstrumentFilter & { grid: PageRequest }, PageResult<InstrumentDto>> = {
    query: PageInstruments,
    access: INSTRUMENT_READ,
    validate: (input) => {
      const { grid, ...rest } = input as { grid: unknown }
      return { ...filter(rest), grid: readPageRequest(new InputReader({ grid })) }
    },
    async handle(input, ctx) {
      const found = await tablePage<InstrumentRow>(
        deps.t.instruments,
        {
          views: {
            mine: [{ created_by: ctx.principal?.userId ?? '' }],
            open: [{ state: { in: [...HELD_STATES, 'issued', 'bounced'] } }],
          },
          where: whereOf(input, today(ctx)),
          orderBy,
        },
        input.grid,
        { serialNo: 'serial_no', drawer: 'drawer_name', ...partnerSearch(deps) }
      )
      return { ...found, rows: await toInstruments(deps, found.rows) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, InstrumentDetailDto> = {
    query: GetInstrument,
    access: INSTRUMENT_READ,
    validate: validator((r) => ({ id: r.text('id', { required: true, pattern: ID }) ?? '' })),
    async handle(input) {
      const r = await deps.t.instruments.findOne({ id: input.id })
      if (!r) throw new NotFoundError(__('Çek/senet bulunamadı.'))
      return detail(deps, r)
    },
  }
  const exportList: QueryHandlerRegistration<
    InstrumentFilter,
    { columns: Array<{ key: string; label: string }>; rows: Array<Record<string, string>> }
  > = {
    query: ExportInstruments,
    access: INSTRUMENT_READ,
    validate: filter,
    async handle(input, ctx) {
      const rows = await deps.t.instruments.select({ where: whereOf(input, today(ctx)), orderBy })
      return {
        columns: [
          { key: 'kind', label: __('Tür') },
          { key: 'serial', label: __('Seri no') },
          { key: 'due', label: __('Vade') },
          { key: 'state', label: __('Durum') },
          { key: 'partner_code', label: __('Cari kodu') },
          { key: 'partner', label: __('Cari') },
          { key: 'drawer', label: __('Keşideci') },
          { key: 'bank', label: __('Banka') },
          { key: 'branch', label: __('Şube') },
          { key: 'place', label: __('Keşide yeri') },
          { key: 'currency', label: __('Para birimi') },
          { key: 'amount', label: __('Tutar') },
          { key: 'amount_local', label: __('Tutar (yerel)') },
          { key: 'endorsed', label: __('Ciro edilen') },
          { key: 'account', label: __('Banka hesabı') },
        ],
        rows: (await toInstruments(deps, rows)).map((i) => ({
          kind: KIND_LABEL[i.kind],
          serial: i.serialNo,
          due: i.dueDate,
          state: STATE_LABEL[i.state],
          partner_code: i.partnerCode,
          partner: i.partnerName,
          drawer: i.drawerName,
          bank: i.bankName,
          branch: i.branch,
          place: i.issuePlace,
          currency: i.currencyCode,
          amount: i.amount,
          amount_local: i.amountLocal,
          endorsed: i.endorsedToName,
          account: i.bankAccountName,
        })),
      }
    },
  }
  const report: QueryHandlerRegistration<Record<string, never>, InstrumentMaturityDto> = {
    query: GetInstrumentMaturity,
    access: INSTRUMENT_READ,
    handle: (_input, ctx) => maturity(deps, today(ctx)),
  }
  type Partner = { id: string; code: string; name: string }
  const partners: QueryHandlerRegistration<Record<string, never>, readonly Partner[]> = {
    query: ListInstrumentPartners,
    access: INSTRUMENT_READ,
    handle: () => deps.partners.list(),
  }
  return [page, get, exportList, report, partners]
}

export const instrumentLink = (r: Pick<InstrumentRow, 'id' | 'direction'>) =>
  `/finance/${r.direction === 'received' ? 'instruments' : 'issued-instruments'}/${r.id}`
export const instrumentResource = (id: string) => ({ type: INSTRUMENT_RESOURCE, id })
