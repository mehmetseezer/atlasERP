/** Muhasebenin "sırada ne var" metinleri; ay kapanışı, vergi takvimi ve çalışma alanı aynı dili kullanır (ADR-0082). */
import { __, translated } from '@atlas/kernel'
import { localDate, type HttpRequestContext } from '@atlas/sdk'
import type { CloseStepDto, CloseStepKeyDto, PeriodCloseDto, TaxFilingDto } from '../../contracts/index.ts'
import { periodName } from '../../application/period-close.ts'
import { dmy, trMoney } from './form-errors.ts'

export interface Todo {
  readonly tone: 'danger' | 'warning' | 'info'
  readonly title: string
  readonly detail: string
  readonly action: { readonly text: string; readonly href?: string; readonly form?: string; readonly primary?: boolean } | null
}
const TONES = ['danger', 'warning', 'info']
export const byTone = (a: Todo, b: Todo): number => TONES.indexOf(a.tone) - TONES.indexOf(b.tone)
export const daysUntil = (date: string): number => Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${localDate(new Date())}T00:00:00Z`)) / 86_400_000)

// --- Ay kapanışı --------------------------------------------------------------------------------

const DOCUMENT: Record<string, string> = translated({
  invoice: 'satış faturası',
  bill: 'alış faturası',
  receipt: 'tahsilat',
  payment: 'ödeme',
  cash_entry: 'kasa/banka fişi',
  instrument_slip: 'çek/senet bordrosu',
})
const STEP: Record<CloseStepKeyDto, string> = translated({
  documents: 'Finans belgeleri kesinleşti',
  payroll: 'Ücret bordrosu kesinleşti',
  depreciation: 'Amortisman ayrıldı',
  revaluation: 'Döviz bakiyeleri değerlendi',
  recurring: 'Dağıtım fişleri yazıldı',
  events: 'Bütün işlemlerin fişi oluştu',
  drafts: 'Taslak fiş kalmadı',
  reconciliation: 'Defter finansla tutuyor',
  reversed: 'Ters bakiye veren hesap yok',
  document_info: 'Elle fişlerin belge bilgisi tam',
  vat_return: 'KDV hazırlığı kesinleşti',
  vat_offset: 'KDV mahsubu yapıldı',
})
const WAITING: Record<CloseStepKeyDto, string> = translated({
  documents: 'Taslakta kalan belgeleri kesinleştirin',
  payroll: 'Ücret bordrosunu kesinleştirin',
  depreciation: 'Amortismanı ayırın',
  revaluation: 'Döviz bakiyelerini değerleyin',
  recurring: 'Dağıtım fişlerini yazın',
  events: 'Fişi oluşmayan işlemleri tamamlayın',
  drafts: 'Taslak fişleri kesinleştirin ya da silin',
  reconciliation: 'Defter ile finans arasındaki farkı giderin',
  reversed: 'Ters bakiye veren hesaplara bakın',
  document_info: 'Elle fişlerin belge bilgisini tamamlayın',
  vat_return: 'KDV hazırlığını kesinleştirin',
  vat_offset: 'KDV mahsubunu yapın',
})
/** O ay için hiç başlanmamış iş: şirketin o ay çalışanı ya da sabit kıymeti olmayabilir. */
const NOT_STARTED: Partial<Record<CloseStepKeyDto, string>> = translated({ payroll: 'Ücret bordrosu açılmamış', depreciation: 'Amortisman çalıştırılmamış' })
const ACTION: Record<CloseStepKeyDto, string> = translated({
  documents: 'Finansı aç',
  payroll: 'Bordroyu aç',
  depreciation: 'Amortismanı aç',
  revaluation: 'Değerlemeyi aç',
  recurring: 'Fişleri yaz',
  events: 'İşlemlere bak',
  drafts: 'Taslaklara bak',
  reconciliation: 'Farklara bak',
  reversed: 'Bilançoyu aç',
  document_info: 'Fişi aç',
  vat_return: 'Hazırlığı aç',
  vat_offset: 'Mahsubu aç',
})

function stepDetail(s: CloseStepDto): string {
  const names = (text: (i: CloseStepDto['items'][number]) => string) => [s.items.map(text).filter(Boolean).join(', '), s.count > s.items.length ? __('ve {count} tane daha', { count: s.count - s.items.length }) : ''].filter(Boolean).join(' ')
  const first = s.items[0]?.code
  switch (s.key) {
    case 'documents':
      return s.items.map((i) => `${i.value} ${DOCUMENT[i.code] ?? i.code}`).join(', ')
    case 'payroll':
      return first === 'none' ? __('Bu ay çalışan varsa bordro dönemi açılmalı; yoksa bir şey yapmanız gerekmez.') : __('Bordro açılmış ama kesinleşmemiş; ücret, vergi ve SGK defterde yok.')
    case 'depreciation':
      return first === 'none' ? __('Bu ay sabit kıymet varsa amortisman ayrılmalı; yoksa bir şey yapmanız gerekmez.') : __('Amortisman hesaplanmış ama kesinleşmemiş.')
    case 'revaluation':
      return [names((i) => (i.text === 'rate' ? __('{code} (ay sonu kuru girilmemiş)', { code: i.code }) : i.code)), s.state === 'todo' ? __('Geçici vergi döneminin sonunda zorunludur.') : __('Geçici vergi dönemi sonu değilse isteğe bağlıdır.')].join('. ')
    case 'recurring':
      return names((i) => `${i.text} (${periodName(i.code)})`)
    case 'events':
      return names((i) => i.text)
    case 'drafts':
      return [names((i) => i.text || __('açıklamasız fiş')), s.items.some((i) => i.value === 'approval') ? __('Onay bekleyen de var.') : ''].filter(Boolean).join('. ')
    case 'reconciliation':
      return s.items.map((i) => (i.code === 'partners' ? __('{count} caride fark var', { count: i.text }) : __('kasa ve bankada {amount} TL fark var', { amount: trMoney(i.value) }))).join(', ')
    case 'reversed':
      return names((i) => `${i.code} ${i.text}`)
    case 'document_info':
      return [names((i) => i.value), __('e-Defterde belge türü ve numarası aranır.')].join('. ')
    case 'vat_return':
      return first === 'none' ? __('Belgelerden hesaplanan tabloyu denetleyip kesinleştirin.') : __('Hazırlık taslakta.')
    case 'vat_offset':
      return first === 'stale' ? __('Mahsuptan sonra KDV hesaplarına kayıt girilmiş; iptal edip yenileyin.') : __('191 ve 391 hesapları dönem sonunda kapanmalı.')
  }
}

function stepHref(ctx: HttpRequestContext, s: CloseStepDto, p: PeriodCloseDto): string {
  const first = s.items[0]?.code ?? ''
  const pages: Record<string, string> = { invoice: 'invoices', bill: 'bills', receipt: 'receipts', payment: 'payments', cash_entry: 'cash-entries', instrument_slip: 'instrument-slips' }
  const to: Record<CloseStepKeyDto, () => string> = {
    documents: () => `/finance/${pages[first] ?? 'workspace'}?status=draft`,
    payroll: () => '/payroll/periods',
    depreciation: () => '/assets/depreciation-runs',
    revaluation: () => '/finance/fx-revaluations',
    recurring: () => ctx.url('recurring.index'),
    events: () => ctx.url('postings.index'),
    drafts: () => `${ctx.url('entries.index')}?status=draft`,
    reconciliation: () => `${ctx.url('reports.reconciliation')}?date=${p.endDate}`,
    reversed: () => `${ctx.url('reports.balance-sheet')}?date=${p.endDate}`,
    document_info: () => ctx.url('entries.show', { id: first }),
    vat_return: () => ctx.url('vat-returns.show', { id: p.id }),
    vat_offset: () => ctx.url('vat-offsets.show', { id: p.id }),
  }
  return to[s.key]()
}

/** Ay kapanışında yapılacaklar, yapılış sırasıyla */
export const closeTodos = (ctx: HttpRequestContext, p: PeriodCloseDto): Todo[] =>
  p.steps
    .filter((s) => s.state !== 'done')
    .map((s) => ({ tone: s.state === 'todo' ? 'warning' : 'info', title: (s.items[0]?.code === 'none' && NOT_STARTED[s.key]) || WAITING[s.key], detail: stepDetail(s), action: { text: ACTION[s.key], href: stepHref(ctx, s, p) } }))
export const doneSteps = (p: PeriodCloseDto): string[] => p.steps.filter((s) => s.state === 'done').map((s) => STEP[s.key])

// --- Vergi takvimi ------------------------------------------------------------------------------

const TAX: Record<TaxFilingDto['kind'], string> = translated({
  vat1: 'KDV beyannamesi',
  vat2: '2 No.lu KDV beyannamesi',
  withholding: 'Muhtasar ve prim hizmet beyannamesi',
  provisional: 'Geçici vergi beyannamesi',
  annual: 'Yıllık vergi beyannamesi',
  e_ledger: 'e-Defter beratı',
})
export const TAX_STATE: Record<TaxFilingDto['state'], { text: string; variant: string }> = translated({
  filed: { text: 'Verildi', variant: 'success' },
  none: { text: 'Gerekmiyor', variant: 'neutral' },
  late: { text: 'Gecikti', variant: 'danger' },
  due: { text: 'Bekliyor', variant: 'warning' },
  upcoming: { text: 'Dönem sürüyor', variant: 'neutral' },
})
export const taxName = (f: Pick<TaxFilingDto, 'kind'>): string => TAX[f.kind]
export function taxPeriod(f: Pick<TaxFilingDto, 'period' | 'from'>): string {
  if (/^\d{4}-\d{2}$/.test(f.period)) return periodName(f.from)
  return f.period.includes('Q') ? __('{year} {no}. dönem', { year: f.period.slice(0, 4), no: f.period.slice(-1) }) : f.period
}
export const dueText = (f: Pick<TaxFilingDto, 'dueDate'>): string => {
  const days = daysUntil(f.dueDate)
  return days < 0 ? __('{days} gün geçti', { days: -days }) : days === 0 ? __('son gün bugün') : __('{days} gün kaldı', { days })
}
export const taxTodo = (ctx: HttpRequestContext, f: TaxFilingDto): Todo => ({
  tone: f.state === 'late' ? 'danger' : daysUntil(f.dueDate) <= 7 ? 'warning' : 'info',
  title: `${taxName(f)}: ${dueText(f)}`,
  detail: `${taxPeriod(f)} · ${__('son gün {date}', { date: dmy(f.dueDate) })}`,
  action: { text: __('Aç'), href: ctx.url('tax-calendar.show', { id: f.id }) },
})
