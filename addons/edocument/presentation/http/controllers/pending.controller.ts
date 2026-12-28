/** e-Belge · Giden · Kesinleşecek faturalar: hangi fatura hangi e-belge olacak, hangisinin eksiği var. */
import { __, translated } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListPendingInvoices, type InvoicePlanDto } from '../../../contracts/index.ts'
import { dmy, str, trMoney } from '../form-errors.ts'
import { KIND, PROFILE } from '../labels.ts'

const VIEWS: ReadonlyArray<{ key: string; label: string; outcomes: ReadonlyArray<InvoicePlanDto['outcome']> }> = translated([
  { key: '', label: 'Tümü', outcomes: [] },
  { key: 'blocked', label: 'Eksiği olan', outcomes: ['blocked'] },
  { key: 'ready', label: 'Kesinleşmeye hazır', outcomes: ['document', 'none', 'unsupported'] },
])
const describe = (plan: InvoicePlanDto) => {
  switch (plan.outcome) {
    case 'document':
      return { badge: { text: __('Hazır'), variant: 'success' }, text: `${KIND[plan.kind]} · ${PROFILE[plan.profile]}` }
    case 'blocked':
      return { badge: { text: __('Eksik var'), variant: 'danger' }, text: '' }
    case 'unsupported':
      return { badge: { text: __('e-Belge çıkmaz'), variant: 'warning' }, text: plan.reason }
    default:
      return { badge: { text: __('e-Belge çıkmaz'), variant: 'neutral' }, text: __('e-Belge kullanımının başlangıcından önceki tarihli ya da kapsam dışı.') }
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { rows, total } = await ctx.queries.ask(ListPendingInvoices, {})
  const view = VIEWS.find((v) => v.key === str(ctx.query.view)) ?? VIEWS[0]!
  const base = ctx.url('pending.show')
  const shown = view.outcomes.length ? rows.filter((r) => view.outcomes.includes(r.plan.outcome)) : rows
  return respond.view('edocument::pending', {
    total,
    limited: total > rows.length ? rows.length : 0,
    active: view.label,
    views: VIEWS.map((v) => ({ label: v.label, href: v.key ? `${base}?view=${v.key}` : base, active: v === view })),
    rows: shown.map((r) => ({
      ...describe(r.plan),
      issues: r.plan.outcome === 'blocked' ? r.plan.issues : [],
      taxpayer: r.plan.outcome === 'blocked' && r.plan.taxpayerToCheck ? `${ctx.url('taxpayers.index')}?partner=${r.plan.taxpayerToCheck}` : '',
      partner: r.partnerName,
      partnerHref: `/contacts/partners/${r.partnerId}`,
      date: dmy(r.invoiceDate),
      total: `${trMoney(r.total)} ${r.currencyCode}`,
      type: r.type === 'purchase_return' ? __('Alış iadesi') : __('Satış faturası'),
      status: r.status === 'draft' ? __('Taslak') : __('Onay bekliyor'),
      // Fatura finansın ekranındadır; yolu modülün dışa açık adresidir.
      href: `/finance/${r.type === 'purchase_return' ? 'bills' : 'invoices'}/${r.id}`,
    })),
  })
}
