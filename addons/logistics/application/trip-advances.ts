/** Sefer avansı (ADR-0077): şoföre ödeme talebi, nakliyeciye avans ödemesi taslağı; parayı finans öder. */
import { ConflictError, NotFoundError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, localDate, sumDecimals, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetTripAdvances, GiveTripAdvance, ListAdvanceAccounts, WithdrawTripAdvance, type Choice, type TripAdvancesDto } from '../contracts/index.ts'
import type { LogisticsDeps } from './deps.ts'
import { TRIP } from './flow.ts'
import { invalid } from './rules.ts'
import { findTripLines } from './trip-line.ts'
import type { TripRow } from './trip.ts'

const ADVANCE = { permission: 'logistics.trip.advance' } as const
const AMOUNT = /^\d{1,13}([.,]\d{1,2})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Avansın karşılığı: şoförün avanstan harcadıkları ya da nakliyeciye ödenecek tutar */
async function against({ t }: LogisticsDeps, trip: TripRow): Promise<string> {
  if (trip.source === 'carrier') return trip.billed_amount ?? sumDecimals([trip.purchase_amount, trip.carrier_extra])
  return sumDecimals((await findTripLines(t.tripLines, trip.id)).filter((l) => l.paidBy === 'driver').map((l) => l.amount))
}

async function advancesOf(deps: LogisticsDeps, trip: TripRow): Promise<TripAdvancesDto> {
  const rows = await deps.t.tripAdvances.find({ trip_id: trip.id }, { orderBy: [['created_at', 'asc']] })
  const states = rows.length ? await deps.advances.states(rows.map((r) => ({ id: r.id, paymentId: r.payment_id }))) : new Map<string, never>()
  const live = rows.filter((r) => states.get(r.id) !== 'cancelled')
  const total = sumDecimals(live.map((r) => r.amount))
  const spent = await against(deps, trip)
  return {
    rows: rows.map((r) => ({ id: r.id, payee: r.payee, date: r.paid_on, amount: r.amount, note: r.note, state: states.get(r.id) ?? 'unknown', paymentId: r.payment_id })),
    total,
    against: spent,
    balance: sumDecimals([total, `-${spent}`]),
  }
}

export function tripAdvanceCommandHandlers(deps: LogisticsDeps) {
  const { t, s, advances } = deps
  const give: CommandHandlerRegistration<{ id: string; amount: string; date?: string; note?: string; accountId?: string }, TripAdvancesDto> = {
    command: GiveTripAdvance,
    access: ADVANCE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const amount = r.text('amount', { required: true, max: 20, pattern: AMOUNT, patternMessage: __('en çok 2 ondalıklı sayı') })?.replace(',', '.') ?? ''
      if (amount && Number(amount) === 0) r.issues.push({ path: 'amount', message: __('sıfırdan büyük olmalı') })
      const date = r.text('date', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
      const note = r.text('note', { max: 200 }) ?? ''
      const accountId = r.text('accountId', { max: 60 }) || undefined
      r.done()
      return { id, amount, note, ...(date ? { date } : {}), ...(accountId ? { accountId } : {}) }
    },
    async handle({ id, amount, date: given, note = '', accountId }, ctx) {
      const trip = await t.trips.lockForUpdate({ id })
      if (!trip) throw new NotFoundError(__('Sefer bulunamadı.'))
      if (trip.status === 'cancelled') throw new ConflictError(__('İptal edilen sefere avans verilmez.'))
      const date = given ?? localDate(ctx.now())
      const advanceId = ctx.newId()
      let paymentId: string | null = null
      if (trip.source === 'carrier') {
        if (!accountId) throw invalid('accountId', __('zorunlu'))
        const carrier = (await t.carriers.findOne({ id: trip.carrier_id! }))!
        paymentId = await advances.payCarrier({ partnerId: carrier.partner_id, amount, date, accountId, reference: sourceText('Sefer avansı: {number}', { number: trip.number }) })
      } else {
        const driver = trip.driver_id ? await s.driver(trip.driver_id) : undefined
        if (!driver) throw new ConflictError(__('Avans için önce sefere sürücü seçin. Sürücü seçiliyse filo sürücülerini görme izniniz yok.'))
        await advances.payDriver({ advanceId, tripNo: trip.number, name: driver.name, amount, date })
      }
      await t.tripAdvances.insert({ id: advanceId, company_id: ctx.companyId!, trip_id: id, payee: trip.source === 'carrier' ? 'carrier' : 'driver', paid_on: date, amount, note, payment_id: paymentId, created_at: ctx.now().toISOString() })
      ctx.audit.resource(TRIP, id)
      return advancesOf(deps, trip)
    },
  }
  const withdraw: CommandHandlerRegistration<{ id: string; advanceId: string }, TripAdvancesDto> = {
    command: WithdrawTripAdvance,
    access: ADVANCE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const advanceId = r.text('advanceId', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id, advanceId }
    },
    async handle({ id, advanceId }, ctx) {
      const trip = await t.trips.lockForUpdate({ id })
      const row = trip && (await t.tripAdvances.findOne({ id: advanceId, trip_id: id }))
      if (!row) throw new NotFoundError(__('Avans bulunamadı.'))
      if (!(await advances.withdraw({ id: row.id, paymentId: row.payment_id }))) throw new ConflictError(__('Avans ödenmiş. Önce finansta ödemeyi iptal edin.'))
      await t.tripAdvances.delete({ id: row.id })
      ctx.audit.resource(TRIP, id)
      return advancesOf(deps, trip)
    },
  }
  return [give, withdraw]
}

export function tripAdvanceQueryHandlers(deps: LogisticsDeps) {
  const get: QueryHandlerRegistration<{ id: string }, TripAdvancesDto> = {
    query: GetTripAdvances,
    access: { permission: 'logistics.trip.read' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle({ id }) {
      const trip = await deps.t.trips.findOne({ id })
      if (!trip) throw new NotFoundError(__('Sefer bulunamadı.'))
      return advancesOf(deps, trip)
    },
  }
  const accounts: QueryHandlerRegistration<Record<string, never>, readonly Choice[]> = { query: ListAdvanceAccounts, access: ADVANCE, handle: () => deps.advances.accounts() }
  return [get, accounts]
}
