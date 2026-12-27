/** Perakende raporları (Modül Kitapçığı pos, "Raporlar") ve çalışma alanının özeti. */
import { ValidationError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, localDate, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetPosOverview, PaymentMethodOptions, PosReportOptions, RunPosReport, type PosOverviewDto, type PosReportDto, type PosReportKind } from '../contracts/index.ts'
import { ZERO, money, sum, text } from '../domain/money.ts'
import type { PosDeps } from './deps.ts'
import type { PaymentRow, ReceiptLineRow } from './detail-rows.ts'
import { visibleReceipt, type ReceiptRow, type ReceiptTeams } from './receipt.ts'
import { COUNTED } from './shift-count.ts'
import { visibleShift, type ShiftRow } from './shift.ts'

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const MAX_DAYS = 366
const CHUNK = 500
const TOP = 100
const REVIEW_LIMIT = 10
const REVIEW_DAYS = 30
type Column = PosReportDto['columns'][number]
const col = (label: string, type: Column['type'] = 'text'): Column => ({ label, type })
const dayAfter = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

interface Criteria {
  kind: PosReportKind
  from: string
  to: string
  storeId?: string
}
type Lookup = ReadonlyMap<string, string>
interface Source {
  readonly receipts: readonly ReceiptRow[]
  readonly stores: Lookup
  readonly registers: Lookup
  /** Anahtar: mağaza|kullanıcı */
  readonly cashiers: Lookup
  lines(rows: readonly ReceiptRow[]): Promise<ReceiptLineRow[]>
  payments(rows: readonly ReceiptRow[]): Promise<PaymentRow[]>
}

function groupBy<T>(rows: readonly T[], key: (row: T) => string): Array<[string, T[]]> {
  const groups = new Map<string, T[]>()
  for (const row of rows) {
    const k = key(row)
    const g = groups.get(k)
    if (g) g.push(row)
    else groups.set(k, [row])
  }
  return [...groups]
}
const total = (rows: ReadonlyArray<{ total: string | null }>) => sum(rows.map((r) => r.total))
const byAmount = (index: number) => (a: { cells: readonly string[] }, b: { cells: readonly string[] }) => money(b.cells[index]).compare(money(a.cells[index]))
const byText = (a: { cells: readonly string[] }, b: { cells: readonly string[] }) => a.cells.join('|').localeCompare(b.cells.join('|'), 'tr')
/** Ortalama tutar; kuruşa yuvarlanır */
const average = (amount: ReturnType<typeof money>, count: number) => (count ? text(amount.multiply({ numerator: 1, denominator: count })) : '')
const share = (part: ReturnType<typeof money>, whole: ReturnType<typeof money>) => (whole.isZero() ? '' : ((Number(part.amount) / Number(whole.amount)) * 100).toFixed(1))
const addUp = (rows: ReadonlyArray<{ cells: readonly string[] }>, i: number) => text(sum(rows.map((r) => r.cells[i])))
const countUp = (rows: ReadonlyArray<{ cells: readonly string[] }>, i: number) => String(rows.reduce((s, r) => s + Number(r.cells[i] || 0), 0))
const sales = (rows: readonly ReceiptRow[]) => rows.filter((r) => r.kind === 'sale' && COUNTED.includes(r.status ?? ''))
const refunds = (rows: readonly ReceiptRow[]) => rows.filter((r) => r.kind === 'return' && r.status === 'paid')

type Report = (source: Source) => Promise<Omit<PosReportDto, 'notes'> & { notes?: string[] }>
const REPORTS: Readonly<Record<Exclude<PosReportKind, 'differences'>, Report>> = {
  async registers({ receipts, stores, registers }) {
    const rows = groupBy(receipts, (r) => r.register_id ?? '')
      .map(([id, own]) => {
        const [sold, returned] = [sales(own), refunds(own)]
        const [gross, back] = [total(sold), total(returned)]
        return { cells: [stores.get(own[0]!.store_id) ?? '', registers.get(id) ?? '', String(sold.length), text(gross), text(back), text(gross.subtract(back)), text(sum(sold.map((r) => r.discount_total))), average(gross, sold.length)] }
      })
      .sort(byText)
    return {
      columns: [col(__('Mağaza')), col(__('Kasa')), col(__('Satış fişi'), 'int'), col(__('Satış'), 'money'), col(__('İade'), 'money'), col(__('Net satış'), 'money'), col(__('İskonto'), 'money'), col(__('Ortalama sepet'), 'money')],
      rows,
      totals: rows.length > 1 ? [__('Toplam'), '', countUp(rows, 2), addUp(rows, 3), addUp(rows, 4), addUp(rows, 5), addUp(rows, 6), average(money(addUp(rows, 3)), Number(countUp(rows, 2)))] : [],
    }
  },
  async hours({ receipts }) {
    const sold = sales(receipts)
    const all = total(sold)
    const rows = groupBy(sold, (r) => r.sold_at.slice(0, 2))
      .map(([hour, own]) => ({ cells: [`${hour}:00 - ${hour}:59`, String(own.length), text(total(own)), average(total(own), own.length), share(total(own), all)] }))
      .sort(byText)
    return {
      columns: [col(__('Saat')), col(__('Satış fişi'), 'int'), col(__('Satış'), 'money'), col(__('Ortalama sepet'), 'money'), col(__('Pay'), 'percent')],
      rows,
      totals: rows.length ? [__('Toplam'), String(sold.length), text(all), average(all, sold.length), ''] : [],
    }
  },
  async payments({ receipts, payments }) {
    const kinds = new Map(receipts.map((r) => [r.id, r.kind]))
    const paid = await payments([...sales(receipts), ...refunds(receipts), ...receipts.filter((r) => r.kind === 'gift_card' && r.status === 'paid')])
    const net = (rows: readonly PaymentRow[], kind: string) => sum(rows.filter((p) => kinds.get(p.receipt_id) === kind).map((p) => p.amount))
    const grouped = groupBy(paid, (p) => p.method).map(([method, own]) => ({ method, sale: net(own, 'sale'), gift: net(own, 'gift_card'), back: net(own, 'return') }))
    const all = grouped.reduce((s, g) => s.add(g.sale), ZERO)
    const rows = PaymentMethodOptions.flatMap(({ value, label }) => {
      const g = grouped.find((x) => x.method === value)
      return g ? [{ cells: [label, text(g.sale), text(g.gift), text(g.back), text(g.sale.add(g.gift).subtract(g.back)), share(g.sale, all)] }] : []
    })
    return {
      columns: [col(__('Ödeme yöntemi')), col(__('Satış'), 'money'), col(__('Hediye çeki satışı'), 'money'), col(__('İade'), 'money'), col(__('Net'), 'money'), col(__('Satıştaki payı'), 'percent')],
      rows,
      totals: rows.length > 1 ? [__('Toplam'), ...[1, 2, 3, 4].map((i) => addUp(rows, i)), ''] : [],
      notes: [sourceText('Hediye çekiyle ödenen satışın parası çek satılırken tahsil edilmiştir.')],
    }
  },
  async cashiers({ receipts, stores, cashiers }) {
    const rows = groupBy(receipts, (r) => `${r.store_id}|${r.cashier_id}`)
      .map(([key, own]) => {
        const sold = sales(own)
        const discount = sum(sold.map((r) => r.discount_total))
        const gross = total(sold)
        return {
          cells: [
            cashiers.get(key) ?? __('Ayrılmış kasiyer'),
            stores.get(own[0]!.store_id) ?? '',
            String(sold.length),
            text(gross),
            average(gross, sold.length),
            text(discount),
            share(discount, gross.add(discount)),
            text(total(refunds(own))),
            String(own.filter((r) => r.status === 'voided').length),
          ],
        }
      })
      .sort(byAmount(3))
    return {
      columns: [col(__('Kasiyer')), col(__('Mağaza')), col(__('Satış fişi'), 'int'), col(__('Satış'), 'money'), col(__('Ortalama sepet'), 'money'), col(__('İskonto'), 'money'), col(__('İskonto oranı'), 'percent'), col(__('Aldığı iade'), 'money'), col(__('İptal ettirilen fiş'), 'int')],
      rows,
      totals: [],
    }
  },
  async returns({ receipts, stores, cashiers, lines }) {
    const back = refunds(receipts)
    const byId = new Map(back.map((r) => [r.id, r]))
    const rows = (await lines(back))
      .map((l) => {
        const r = byId.get(l.receipt_id)!
        return { link: { kind: 'receipt' as const, id: r.id }, cells: [r.number, r.sold_on ?? '', stores.get(r.store_id) ?? '', cashiers.get(`${r.store_id}|${r.cashier_id}`) ?? '', l.name, l.qty, l.uom_code, l.total, r.original_id ? __('Fişli') : __('Fişsiz')] }
      })
      .sort((a, b) => b.cells[0]!.localeCompare(a.cells[0]!))
    return {
      columns: [col(__('İade fişi')), col(__('Tarih'), 'date'), col(__('Mağaza')), col(__('Kasiyer')), col(__('Ürün')), col(__('Miktar'), 'decimal'), col(__('Birim')), col(__('Tutar'), 'money'), col(__('Dayanak'))],
      rows,
      totals: rows.length ? [__('Toplam'), '', '', '', '', '', '', addUp(rows, 7), ''] : [],
    }
  },
  async products({ receipts, lines }) {
    const sold = await lines(sales(receipts))
    const rows = groupBy(sold, (l) => `${l.variant_id}|${l.uom_code}`)
      .map(([, own]) => {
        const qty = own.reduce((s, l) => s + Math.round(Number(l.qty) * 1000), 0)
        return { cells: [own.at(-1)!.code, own.at(-1)!.name, (qty / 1000).toFixed(3), own[0]!.uom_code, text(sum(own.map((l) => l.total))), text(sum(own.map((l) => l.discount)))] }
      })
      .sort(byAmount(4))
    return {
      columns: [col(__('Kod')), col(__('Ürün')), col(__('Miktar'), 'decimal'), col(__('Birim')), col(__('Satış'), 'money'), col(__('İskonto'), 'money')],
      rows: rows.slice(0, TOP),
      totals: [],
      ...(rows.length > TOP ? { notes: [sourceText('En çok satan {TOP} ürün listelenir; dönemde {count} ürün satıldı.', { TOP, count: rows.length })] } : {}),
    }
  },
}

function differences(shifts: readonly ShiftRow[], { stores, registers, cashiers }: Pick<Source, 'stores' | 'registers' | 'cashiers'>): PosReportDto {
  const rows = shifts.map((s) => ({
    link: { kind: 'shift' as const, id: s.id },
    cells: [
      s.number,
      localDate(new Date(s.closed_at)),
      stores.get(s.store_id) ?? '',
      registers.get(s.register_id) ?? '',
      cashiers.get(`${s.store_id}|${s.cashier_id}`) ?? '',
      s.expected_cash ?? '',
      s.counted_cash ?? '',
      s.difference ?? '',
      s.approved_by_id ? (cashiers.get(`${s.store_id}|${s.approved_by_id}`) ?? __('Mağaza müdürü')) : '',
    ],
  }))
  return {
    columns: [col(__('Vardiya')), col(__('Kapanış'), 'date'), col(__('Mağaza')), col(__('Kasa')), col(__('Kasiyer')), col(__('Beklenen nakit'), 'money'), col(__('Sayılan nakit'), 'money'), col(__('Fark'), 'money'), col(__('Farkı onaylayan'))],
    rows,
    totals: rows.length > 1 ? [__('Toplam'), '', '', '', '', addUp(rows, 5), addUp(rows, 6), addUp(rows, 7), ''] : [],
    notes: [],
  }
}

export function reportQueryHandlers({ t }: PosDeps, teams: ReceiptTeams) {
  async function lookups(): Promise<Pick<Source, 'stores' | 'registers' | 'cashiers'>> {
    const [stores, registers, cashiers] = await Promise.all([t.stores.find({}), t.registers.find({}), t.cashiers.find({})])
    return { stores: new Map(stores.map((s) => [s.id, s.name])), registers: new Map(registers.map((r) => [r.id, r.name])), cashiers: new Map(cashiers.map((c) => [`${c.store_id}|${c.user_id}`, c.user_name])) }
  }
  const chunked = async <T>(rows: readonly ReceiptRow[], load: (ids: string[]) => Promise<T[]>): Promise<T[]> => {
    const out: T[] = []
    for (let i = 0; i < rows.length; i += CHUNK) out.push(...(await load(rows.slice(i, i + CHUNK).map((r) => r.id))))
    return out
  }
  const closedShifts = async (ctx: Pick<HandlerContext, 'principal' | 'can'>, { from, to, storeId }: Criteria) => {
    const visible = await visibleShift(ctx, teams)
    const range = { from: `${dayAfter(from, -1)}T00:00:00.000Z`, before: `${dayAfter(to, 2)}T00:00:00.000Z` }
    return (await t.shifts.select({ where: { closed_at: range, ...(storeId ? { store_id: storeId } : {}) }, orderBy: [['closed_at', 'desc']] })).filter((s) => {
      const day = localDate(new Date(s.closed_at))
      return visible(s) && day >= from && day <= to
    })
  }
  const run: QueryHandlerRegistration<Criteria, PosReportDto> = {
    query: RunPosReport,
    access: { permission: 'pos.report.read' },
    validate(input) {
      const r = new InputReader(input)
      const kind = r.text('kind', { required: true, pattern: new RegExp(`^(${PosReportOptions.map((o) => o.value).join('|')})$`) }) ?? ''
      const from = r.text('from', { required: true, pattern: DATE_PATTERN }) ?? ''
      const to = r.text('to', { required: true, pattern: DATE_PATTERN }) ?? ''
      const storeId = r.text('storeId', { pattern: ID })
      r.done()
      if (to < from) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'to', message: __('başlangıçtan önce olamaz') }])
      if (to >= dayAfter(from, MAX_DAYS)) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'to', message: __('dönem en çok {MAX_DAYS} gün', { MAX_DAYS }) }])
      return { kind: kind as PosReportKind, from, to, ...(storeId ? { storeId } : {}) }
    },
    async handle(input, ctx) {
      const names = await lookups()
      if (input.kind === 'differences') return differences(await closedShifts(ctx, input), names)
      const visible = await visibleReceipt(ctx, teams)
      const receipts = (await t.receipts.select({ where: { sold_on: { from: input.from, before: dayAfter(input.to, 1) }, status: { not: 'draft' }, ...(input.storeId ? { store_id: input.storeId } : {}) } })).filter(visible)
      const report = await REPORTS[input.kind]({
        ...names,
        receipts,
        lines: (rows) => chunked(rows, (ids) => t.receiptLines.select({ where: { receipt_id: { in: ids } } })),
        payments: (rows) => chunked(rows, (ids) => t.payments.select({ where: { receipt_id: { in: ids } } })),
      })
      return { ...report, notes: report.notes ?? [] }
    },
  }
  const overview: QueryHandlerRegistration<Record<string, never>, PosOverviewDto | null> = {
    query: GetPosOverview,
    access: { permission: 'pos.workspace.read' },
    async handle(_input, ctx) {
      if (!(await ctx.can('pos.receipt.read')) || !(await ctx.can('pos.shift.read'))) return null
      const today = localDate(ctx.now())
      const [names, seesReceipt, seesShift, sold, live, noted] = await Promise.all([
        lookups(),
        visibleReceipt(ctx, teams),
        visibleShift(ctx, teams),
        t.receipts.select({ where: { sold_on: today, status: { not: 'draft' } } }),
        t.shifts.select({ where: { status: { in: ['open', 'closing'] } }, orderBy: [['opened_at', 'asc']] }),
        t.receipts.select({ where: { sold_on: { from: dayAfter(today, -REVIEW_DAYS) }, status: { not: 'draft' }, review_note: { not: '' } }, orderBy: [['created_at', 'desc']] }),
      ])
      const mine = sold.filter(seesReceipt)
      const shifts = live.filter(seesShift)
      const register = (s: ShiftRow) => names.registers.get(s.register_id) ?? ''
      return {
        today: { receipts: sales(mine).length, sales: text(total(sales(mine))), returns: text(total(refunds(mine))) },
        openShifts: shifts.filter((s) => s.status === 'open').map((s) => ({ id: s.id, number: s.number, register: register(s), cashier: names.cashiers.get(`${s.store_id}|${s.cashier_id}`) ?? '', openedAt: s.opened_at })),
        waiting: shifts.filter((s) => s.status === 'closing').map((s) => ({ id: s.id, number: s.number, register: register(s), error: s.post_error })),
        review: noted.filter(seesReceipt).slice(0, REVIEW_LIMIT).map((r) => ({ id: r.id, number: r.number, note: r.review_note, on: r.sold_on ?? '' })),
      }
    },
  }
  return [run, overview]
}
