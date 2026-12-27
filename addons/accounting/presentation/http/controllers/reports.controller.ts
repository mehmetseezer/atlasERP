/** Genel muhasebe · Defterler ve mizan: yevmiye defteri, büyük defter, hesap ekstresi, mizan (ekran ve CSV). */
import { __, translated } from '@atlas/kernel'
import { respond, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetAccountStatement,
  GetGeneralLedger,
  GetJournalBook,
  GetReportLookups,
  GetTrialBalance,
  type GeneralLedgerDto,
  type JournalBookDto,
  type LedgerSectionDto,
  type TrialBalanceAmountsDto,
  type TrialBalanceDto,
} from '../../../contracts/index.ts'
import { balanceText, dmy, formFailure, str, trMoney, type FormFailure } from '../form-errors.ts'
import { DOCUMENT_TYPE, ENTRY_TYPE } from '../labels.ts'

export const DATE = /^\d{4}-\d{2}-\d{2}$/
/** Ekranda gösterilen en çok satır; tamamı CSV'dedir */
const MAX_ROWS = 2000

/** Adres çubuğundan aralık; ters girilen uçlar yer değiştirir. */
export function range(ctx: HttpRequestContext): { from?: string; to?: string } {
  const [from, to] = [str(ctx.query.from), str(ctx.query.to)].map((v) => (DATE.test(v) ? v : ''))
  if (from && to && from > to) return { from: to, to: from }
  return { ...(from ? { from } : {}), ...(to ? { to } : {}) }
}
export const queryText = (values: Record<string, string | undefined>) =>
  `?${Object.entries(values)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${encodeURIComponent(v!)}`)
    .join('&')}`
export const csv = (name: string, header: string[], rows: string[][]): HttpResponse => ({
  kind: 'download',
  filename: `${name}.csv`,
  contentType: 'text/csv; charset=utf-8',
  body: toCsv(header, rows),
})
const amount = (v: string) => (/[1-9]/.test(v) ? trMoney(v) : '')

interface Page {
  readonly view: string
  readonly route: string
  readonly filter: Record<string, string | undefined>
}
/** Raporu okur ve ekranı çizer; geçersiz aralık ya da hesap, süzgecin yanında ileti olur. */
export async function page<T extends { from: string; to: string; openingMissing: boolean }>(
  ctx: HttpRequestContext,
  { view, route, filter }: Page,
  ask: (() => Promise<T>) | undefined,
  present: (report: T) => Record<string, unknown>,
  extra: Record<string, unknown> = {}
): Promise<HttpResponse> {
  let report: T | undefined
  let failure: FormFailure | undefined
  try {
    report = await ask?.()
  } catch (error) {
    failure = formFailure(error)
  }
  const shown = { ...filter, from: report?.from ?? filter.from, to: report?.to ?? filter.to }
  return respond.view(
    `accounting::reports/${view}`,
    {
      ...extra,
      failure,
      filter: Object.fromEntries(Object.entries(shown).map(([k, v]) => [k, v ?? ''])),
      period: report ? `${dmy(report.from)} – ${dmy(report.to)}` : '',
      openingMissing: report?.openingMissing ?? false,
      report: report ? present(report) : null,
      links: {
        self: ctx.url(`${route}`),
        export: report ? `${ctx.url(`${route}-export`)}${queryText(shown)}` : '',
      },
    },
    failure ? 422 : 200
  )
}
const entryUrl = async (ctx: HttpRequestContext) => {
  const can = await ctx.can('accounting.entry.read')
  return (id: string) => (can ? ctx.url('entries.show', { id }) : '')
}

// --- Yevmiye defteri ----------------------------------------------------------------------------

const documentText = (l: { documentType: string; documentNo: string; documentDate: string }) =>
  [DOCUMENT_TYPE[l.documentType] ?? '', l.documentNo, dmy(l.documentDate)].filter(Boolean).join(' · ')

export async function journal(ctx: HttpRequestContext): Promise<HttpResponse> {
  const href = await entryUrl(ctx)
  const filter = range(ctx)
  return page<JournalBookDto>(
    ctx,
    { view: 'journal', route: 'reports.journal', filter },
    () => ctx.queries.ask(GetJournalBook, filter),
    (r) => {
      let shown = 0
      const entries = r.entries.filter((e) => (shown += e.lines.length) <= MAX_ROWS)
      return {
        count: r.entries.length,
        hidden: r.entries.length - entries.length,
        provisional: r.entries.some((e) => !e.isFinal),
        totalDebit: trMoney(r.totalDebit),
        totalCredit: trMoney(r.totalCredit),
        entries: entries.map((e) => ({
          no: e.journalNo,
          isFinal: e.isFinal,
          number: e.number,
          date: dmy(e.date),
          type: ENTRY_TYPE[e.type],
          description: e.description,
          href: href(e.id),
          debit: trMoney(e.debit),
          credit: trMoney(e.credit),
          lines: e.lines.map((l) => ({
            account: l.accountCode,
            name: l.accountName,
            detail: [l.partnerName, l.costCenterCode, l.description].filter(Boolean).join(' · '),
            document: documentText(l),
            debit: amount(l.debit),
            credit: amount(l.credit),
          })),
        })),
      }
    }
  )
}
export async function journalExport(ctx: HttpRequestContext): Promise<HttpResponse> {
  const r = await ctx.queries.ask(GetJournalBook, range(ctx))
  return csv(
    `yevmiye-defteri-${r.from}-${r.to}`,
    [
      __('Madde no'),
      __('Madde no kesin'),
      __('Tarih'),
      __('Fiş no'),
      __('Fiş türü'),
      __('Fiş açıklaması'),
      __('Hesap kodu'),
      __('Hesap adı'),
      __('Cari'),
      __('Masraf merkezi'),
      __('Satır açıklaması'),
      __('Belge türü'),
      __('Belge no'),
      __('Belge tarihi'),
      __('Borç (TRY)'),
      __('Alacak (TRY)'),
    ],
    r.entries.flatMap((e) =>
      e.lines.map((l) => [
        String(e.journalNo),
        e.isFinal ? __('Evet') : __('Hayır'),
        e.date,
        e.number,
        ENTRY_TYPE[e.type] ?? e.type,
        e.description,
        l.accountCode,
        l.accountName,
        l.partnerName,
        l.costCenterCode,
        l.description,
        DOCUMENT_TYPE[l.documentType] ?? '',
        l.documentNo,
        l.documentDate,
        l.debit,
        l.credit,
      ])
    )
  )
}

// --- Büyük defter ve hesap ekstresi -------------------------------------------------------------

const presentSection = (s: LedgerSectionDto, href: (id: string) => string, limit: number) => ({
  code: s.accountCode,
  name: s.accountName,
  opening: balanceText(s.opening),
  debit: trMoney(s.debit),
  credit: trMoney(s.credit),
  balance: balanceText(s.balance),
  count: s.lines.length,
  hidden: Math.max(0, s.lines.length - limit),
  lines: s.lines.slice(0, limit).map((l) => ({
    date: dmy(l.date),
    number: l.entryNo,
    href: href(l.entryId),
    account: l.accountCode === s.accountCode ? '' : l.accountCode,
    description: l.description,
    detail: [l.lineDescription === l.description ? '' : l.lineDescription, l.partnerName, l.costCenterCode]
      .filter(Boolean)
      .join(' · '),
    document: l.documentNo,
    debit: amount(l.debit),
    credit: amount(l.credit),
    balance: balanceText(l.balance),
  })),
})
const SECTION_HEADER = translated([
  'Hesap kodu',
  'Hesap adı',
  'Alt hesap',
  'Tarih',
  'Fiş no',
  'Fiş açıklaması',
  'Satır açıklaması',
  'Cari',
  'Masraf merkezi',
  'Belge no',
  'Borç (TRY)',
  'Alacak (TRY)',
  'Bakiye (TRY)',
])
const sectionRows = (s: LedgerSectionDto, from: string): string[][] => {
  const row = (date: string, text: string, debit: string, credit: string, balance: string) => [
    s.accountCode,
    s.accountName,
    '',
    date,
    '',
    text,
    '',
    '',
    '',
    '',
    debit,
    credit,
    balance,
  ]
  return [
    row(from, __('Devir'), '', '', s.opening),
    ...s.lines.map((l) => [
      s.accountCode,
      s.accountName,
      l.accountCode,
      l.date,
      l.entryNo,
      l.description,
      l.lineDescription,
      l.partnerName,
      l.costCenterCode,
      l.documentNo,
      l.debit,
      l.credit,
      l.balance,
    ]),
    row('', __('Toplam'), s.debit, s.credit, s.balance),
  ]
}

const ledgerFilter = (ctx: HttpRequestContext) => {
  const accountCode = str(ctx.query.accountCode).trim()
  return { ...range(ctx), ...(accountCode ? { accountCode } : {}) }
}
export async function ledger(ctx: HttpRequestContext): Promise<HttpResponse> {
  const href = await entryUrl(ctx)
  const filter = ledgerFilter(ctx)
  return page<GeneralLedgerDto>(
    ctx,
    { view: 'ledger', route: 'reports.ledger', filter: { accountCode: '', ...filter } },
    () => ctx.queries.ask(GetGeneralLedger, filter),
    (r) => {
      let left = MAX_ROWS
      return {
        sections: r.sections.map((s) => {
          const shown = presentSection(s, href, left)
          left = Math.max(0, left - s.lines.length)
          return {
            ...shown,
            statement: `${ctx.url('reports.statement')}${queryText({ accountCode: s.accountCode, from: r.from, to: r.to })}`,
          }
        }),
      }
    }
  )
}
export async function ledgerExport(ctx: HttpRequestContext): Promise<HttpResponse> {
  const r = await ctx.queries.ask(GetGeneralLedger, ledgerFilter(ctx))
  return csv(
    `buyuk-defter-${r.from}-${r.to}`,
    SECTION_HEADER,
    r.sections.flatMap((s) => sectionRows(s, r.from))
  )
}

const statementFilter = (ctx: HttpRequestContext) => ({
  // Listeden "120 Alıcılar" yapıştırılmış olabilir; kod ilk parçadır.
  accountCode: str(ctx.query.accountCode).trim().split(/\s/)[0]!,
  ...range(ctx),
  ...(str(ctx.query.partnerId) ? { partnerId: str(ctx.query.partnerId) } : {}),
  ...(str(ctx.query.costCenterId) ? { costCenterId: str(ctx.query.costCenterId) } : {}),
})
export async function statement(ctx: HttpRequestContext): Promise<HttpResponse> {
  const filter = statementFilter(ctx)
  const [href, lookups] = await Promise.all([entryUrl(ctx), ctx.queries.ask(GetReportLookups, {})])
  const named = (list: ReadonlyArray<{ id: string; code: string; name: string }>) =>
    list.map((x) => ({ value: x.id, label: `${x.code} ${x.name}` }))
  return page(
    ctx,
    { view: 'statement', route: 'reports.statement', filter: { partnerId: '', costCenterId: '', ...filter } },
    filter.accountCode ? () => ctx.queries.ask(GetAccountStatement, filter) : undefined,
    (r) => presentSection(r, href, MAX_ROWS),
    {
      options: {
        accounts: lookups.accounts,
        partners: named(lookups.partners),
        costCenters: named(lookups.costCenters),
      },
    }
  )
}
export async function statementExport(ctx: HttpRequestContext): Promise<HttpResponse> {
  const r = await ctx.queries.ask(GetAccountStatement, statementFilter(ctx))
  return csv(`hesap-ekstresi-${r.accountCode}-${r.from}-${r.to}`, SECTION_HEADER, sectionRows(r, r.from))
}

// --- Mizan --------------------------------------------------------------------------------------

const LEVELS = translated([
  { value: 'main', label: 'Ana hesap' },
  { value: 'sub', label: 'Alt hesap' },
  { value: 'partner', label: 'Cari kırılımı' },
] as const)
const CLOSINGS = translated([
  { value: 'include', label: 'Dahil' },
  { value: 'exclude', label: 'Hariç' },
])
const trialFilter = (ctx: HttpRequestContext) => ({
  ...range(ctx),
  level: LEVELS.find((l) => l.value === str(ctx.query.level))?.value ?? ('main' as const),
  excludeClosing: str(ctx.query.closing) === 'exclude',
})
const trialAmounts = (r: TrialBalanceAmountsDto, format: (v: string) => string) =>
  [r.debit, r.credit, r.totalDebit, r.totalCredit, r.balanceDebit, r.balanceCredit].map(format)

export async function trial(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { excludeClosing, ...filter } = trialFilter(ctx)
  return page<TrialBalanceDto>(
    ctx,
    { view: 'trial', route: 'reports.trial', filter: { ...filter, closing: excludeClosing ? 'exclude' : 'include' } },
    () => ctx.queries.ask(GetTrialBalance, { ...filter, excludeClosing }),
    (r) => ({
      isBalanced: r.isBalanced,
      totals: trialAmounts(r.totals, trMoney),
      rows: r.rows.map((x) => ({
        code: x.code,
        name: x.name,
        isMain: x.level === 3,
        indent: 12 + (x.level - 3) * 16,
        amounts: trialAmounts(x, amount),
        href:
          x.kind === 'partner' && !x.partnerId
            ? ''
            : `${ctx.url('reports.statement')}${queryText({
                accountCode: x.accountCode,
                from: r.from,
                to: r.to,
                partnerId: x.partnerId ?? undefined,
              })}`,
      })),
    }),
    { levels: LEVELS, closings: CLOSINGS }
  )
}
export async function trialExport(ctx: HttpRequestContext): Promise<HttpResponse> {
  const r = await ctx.queries.ask(GetTrialBalance, trialFilter(ctx))
  return csv(
    `mizan-${r.from}-${r.to}`,
    [
      __('Hesap kodu'),
      __('Cari kodu'),
      __('Ad'),
      __('Dönem borç (TRY)'),
      __('Dönem alacak (TRY)'),
      __('Kümülatif borç (TRY)'),
      __('Kümülatif alacak (TRY)'),
      __('Borç bakiyesi (TRY)'),
      __('Alacak bakiyesi (TRY)'),
    ],
    [
      ...r.rows.map((x) => [
        x.accountCode,
        x.kind === 'partner' ? x.code : '',
        x.name,
        ...trialAmounts(x, (v) => v),
      ]),
      ['', '', __('Toplam'), ...trialAmounts(r.totals, (v) => v)],
    ]
  )
}
