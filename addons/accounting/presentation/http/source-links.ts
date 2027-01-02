/** Fişin kaynak belgesinin sayfası (ADR-0082). Belgeyi açma izni hedef sayfada denetlenir. */
interface Source {
  readonly module: string
  readonly type: string
  readonly id: string
}
const PAGES: Readonly<Record<string, string>> = {
  'finance.cash_entry': '/finance/cash-entries',
  'finance.instrument_slip': '/finance/instrument-slips',
  'finance.fx_revaluation': '/finance/fx-revaluations',
  'finance.fx_revaluation_reversal': '/finance/fx-revaluations',
  'payroll.payroll_period': '/payroll/periods',
  'payroll.termination': '/payroll/terminations',
  'payroll.severance_provision': '/payroll/severance-provisions',
  'stock.stock_transfer': '/stock/transfers',
  'stock.stock_count': '/stock/counts',
  'assets.revaluation': '/assets/revaluations',
  'assets.disposal': '/assets/disposals',
  'hr.expense': '/hr/expenses',
  'accounting.vat_offset': '/accounting/vat-offsets',
  'accounting.recurring': '/accounting/recurring',
}

/** `description`: fişin defter dilindeki açıklaması; fatura ve ödemenin tarafı yalnızca oradan bilinir. Sayfası yoksa boş döner. */
export function sourceHref(source: Source, description: string): string {
  const key = `${source.module}.${source.type}`
  if (key === 'finance.invoice') return `/finance/${/^(?:Alış|Serbest|Gider pusulası)/.test(description) ? 'bills' : 'invoices'}/${source.id}`
  if (key === 'finance.payment') return `/finance/${/^Tahsilat/.test(description) ? 'receipts' : 'payments'}/${source.id}`
  return PAGES[key] ? `${PAGES[key]}/${source.id}` : ''
}
