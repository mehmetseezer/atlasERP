/** Genel muhasebe · Mali tablolar · Bilanço ve gelir tablosu (ekran ve CSV). */
import { __, translated } from '@atlas/kernel'
import type { HttpRequestContext, HttpResponse } from '@atlas/sdk'
import {
  GetBalanceSheet,
  GetIncomeStatement,
  type BalanceSheetDto,
  type IncomeStatementDto,
  type StatementRowDto,
} from '../../../contracts/index.ts'
import { dmy, str, trMoney } from '../form-errors.ts'
import { DATE, csv, page, queryText, range } from './reports.controller.ts'

const isZero = (v: string) => !/[1-9]/.test(v)
/** Mali tabloda eksi tutar ayraç içinde yazılır. */
const cell = (v: string | null) => (v === null || isZero(v) ? '' : v.startsWith('-') ? `(${trMoney(v.slice(1))})` : trMoney(v))
const INDENT: Record<StatementRowDto['kind'], number> = { section: 12, group: 12, account: 36, subtotal: 12, total: 12 }

const present = (rows: readonly StatementRowDto[], href: (code: string) => string) =>
  rows.map((r) => ({
    code: r.code,
    label: r.label,
    strong: r.kind !== 'account',
    band: r.kind === 'section' || r.kind === 'subtotal' || r.kind === 'total',
    indent: INDENT[r.kind],
    amounts: [r.current, r.previous].slice(0, r.previous === null ? 1 : 2).map((v) => (r.kind === 'total' && isZero(v!) ? trMoney('0') : cell(v))),
    href: r.kind === 'account' ? href(r.code) : '',
  }))
const statementLink = (ctx: HttpRequestContext, from: string, to: string) => (accountCode: string) =>
  `${ctx.url('reports.statement')}${queryText({ accountCode, from, to })}`
const HEADER = (current: string, previous: string) => [__('Kod'), __('Kalem'), `${current} (TRY)`, ...(previous ? [`${previous} (TRY)`] : [])]
const csvRows = (rows: readonly StatementRowDto[]) =>
  rows.map((r) => [r.code, r.label, r.current, ...(r.previous === null ? [] : [r.previous])])

// --- Bilanço ------------------------------------------------------------------------------------

const COMPARE = translated([
  { value: 'year_end', label: 'Önceki yıl sonu' },
  { value: 'same_date', label: 'Geçen yılın aynı günü' },
  { value: 'none', label: 'Karşılaştırma yok' },
] as const)
const balanceFilter = (ctx: HttpRequestContext) => {
  const date = str(ctx.query.date)
  return {
    ...(DATE.test(date) ? { date } : {}),
    compare: COMPARE.find((c) => c.value === str(ctx.query.compare))?.value ?? ('year_end' as const),
  }
}
export function balanceSheet(ctx: HttpRequestContext): Promise<HttpResponse> {
  const filter = balanceFilter(ctx)
  return page<BalanceSheetDto & { from: string; to: string }>(
    ctx,
    { view: 'balance-sheet', route: 'reports.balance-sheet', filter: { date: '', ...filter } },
    async () => {
      const r = await ctx.queries.ask(GetBalanceSheet, filter)
      return { ...r, from: `${r.date.slice(0, 4)}-01-01`, to: r.date }
    },
    (r) => {
      const href = statementLink(ctx, r.from, r.to)
      return {
        date: dmy(r.date),
        dateValue: r.date,
        columns: [dmy(r.date), ...(r.previousDate ? [dmy(r.previousDate)] : [])],
        sides: [
          { title: __('Aktif (varlıklar)'), rows: present(r.assets, href) },
          { title: __('Pasif (kaynaklar)'), rows: present(r.liabilities, href) },
        ],
        isEmpty: r.assets.length + r.liabilities.length <= 7 && [...r.assets, ...r.liabilities].every((x) => isZero(x.current)),
        isBalanced: r.isBalanced,
        isClosed: r.isClosed,
        unreflected: isZero(r.unreflectedCosts) ? '' : trMoney(r.unreflectedCosts),
        reversed: r.reversed.map((x) => ({
          code: x.accountCode,
          name: x.accountName,
          partners: x.partnerCount,
          amount: trMoney(x.amount),
          href: href(x.accountCode),
        })),
      }
    },
    { compares: COMPARE }
  )
}
export async function balanceSheetExport(ctx: HttpRequestContext): Promise<HttpResponse> {
  const r = await ctx.queries.ask(GetBalanceSheet, balanceFilter(ctx))
  return csv(`bilanco-${r.date}`, HEADER(r.date, r.previousDate ?? ''), [...csvRows(r.assets), ...csvRows(r.liabilities)])
}

// --- Gelir tablosu ------------------------------------------------------------------------------

const incomeFilter = (ctx: HttpRequestContext) => ({ ...range(ctx), compare: str(ctx.query.compare) !== 'none' })
export function incomeStatement(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { compare, ...dates } = incomeFilter(ctx)
  return page<IncomeStatementDto & { openingMissing: boolean }>(
    ctx,
    { view: 'income-statement', route: 'reports.income-statement', filter: { ...dates, compare: compare ? 'year' : 'none' } },
    // Gelir tablosu hesapları devretmez; açılış fişinin eksikliği bu raporu etkilemez.
    async () => ({ ...(await ctx.queries.ask(GetIncomeStatement, { ...dates, compare })), openingMissing: false }),
    (r) => {
      const of = (label: string) => r.rows.find((x) => x.code === '' && x.label === label)
      const tile = (title: string, label: string, icon: string) => {
        const row = of(label)!
        return {
          title,
          value: trMoney(row.current),
          icon,
          ...(row.previous === null ? {} : { trendLabel: __('Geçen yıl {previous}', { previous: trMoney(row.previous) }) }),
          alert: row.current.startsWith('-'),
        }
      }
      return {
        columns: [
          `${dmy(r.from)} – ${dmy(r.to)}`,
          ...(r.previousFrom ? [`${dmy(r.previousFrom)} – ${dmy(r.previousTo)}`] : []),
        ],
        rows: present(r.rows, statementLink(ctx, r.from, r.to)),
        isEmpty: r.rows.every((x) => isZero(x.current) && isZero(x.previous ?? '')),
        unreflected: isZero(r.unreflectedCosts) ? '' : trMoney(r.unreflectedCosts),
        tiles: [
          tile(__('Net satışlar'), __('Net satışlar'), 'ti ti-shopping-cart'),
          tile(__('Brüt satış kârı'), __('Brüt satış kârı veya zararı'), 'ti ti-chart-bar'),
          tile(__('Faaliyet kârı'), __('Faaliyet kârı veya zararı'), 'ti ti-building-factory'),
          tile(__('Dönem net kârı'), __('Dönem net kârı veya zararı'), 'ti ti-chart-line'),
        ],
      }
    },
    {
      compares: [
        { value: 'year', label: __('Geçen yılın aynı dönemi') },
        { value: 'none', label: __('Karşılaştırma yok') },
      ],
    }
  )
}
export async function incomeStatementExport(ctx: HttpRequestContext): Promise<HttpResponse> {
  const r = await ctx.queries.ask(GetIncomeStatement, incomeFilter(ctx))
  const previous = r.previousFrom ? `${r.previousFrom} / ${r.previousTo}` : ''
  return csv(`gelir-tablosu-${r.from}-${r.to}`, HEADER(`${r.from} / ${r.to}`, previous), csvRows(r.rows))
}
