/** Proje · Zaman ve masraf faturalama: onaylı kayıtlardan satış faturası taslağı (Modül Kitapçığı project, kabul 1). */
import { __ } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { CanInvoiceTime, InvoiceTimesheets, ListBillableExpenses, ListBillableTime, ListProjects } from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { dmy, hourText, moneyText, personNames, picked, taskNames } from '../time-view.ts'

async function page(ctx: HttpRequestContext, projectId: string, failure: FormFailure | null, status = 200): Promise<HttpResponse> {
  const [all, costs, projects, ready, canDraft] = await Promise.all([
    ctx.queries.ask(ListBillableTime, {}),
    ctx.queries.ask(ListBillableExpenses, {}),
    ctx.queries.ask(ListProjects, {}),
    ctx.queries.ask(CanInvoiceTime, {}),
    ctx.can('finance.invoice.create'),
  ])
  const waiting = projects.filter((p) => [...all, ...costs].some((r) => r.projectId === p.id))
  // Tek proje bekliyorsa doğrudan açılır.
  const project = projects.find((p) => p.id === projectId) ?? (waiting.length === 1 && !projectId ? waiting[0] : undefined)
  const rows = project ? all.filter((r) => r.projectId === project.id) : []
  const [task, person] = await Promise.all([taskNames(ctx), personNames(ctx)])
  const chosen = new Set(picked(ctx))
  const count = (id: string) => [...all, ...costs].filter((r) => r.projectId === id).length
  return respond.view(
    'project::billing',
    {
      project: project ? { id: project.id, title: `${project.code} · ${project.name}`, href: ctx.url('projects.show', { id: project.id }) } : null,
      waiting: waiting.map((p) => ({ title: `${p.code} · ${p.name}`, count: count(p.id), href: `${ctx.url('billing.index')}?projectId=${p.id}`, current: p.id === project?.id })),
      rows: rows.map((r) => ({
        id: r.id,
        href: ctx.url('timesheets.show', { id: r.id }),
        rated: r.rate !== null,
        checked: failure ? chosen.has(r.id) : r.rate !== null,
        cells: [dmy(r.workDate), person(r.userId), task(r.taskId), r.description, hourText(r.hours), r.rate === null ? __('Ücret yok') : moneyText(r.rate, r.currencyCode), moneyText(r.amount, r.currencyCode)],
      })),
      expenses: costs.filter((r) => r.projectId === project?.id).map((r) => ({
        id: r.id,
        href: ctx.url('expenses.show', { id: r.id }),
        checked: failure ? chosen.has(r.id) : true,
        cells: [dmy(r.spentOn), r.description, r.documentNo, moneyText(r.amount, r.currencyCode)],
      })),
      warnings: [
        ...(ready ? [] : [__('Fatura açmak için Finans modülü kurulu ve etkin olmalı.')]),
        ...(ready && !canDraft ? [__('Fatura taslağı açmak için Finans modülünde fatura oluşturma izni gerekir.')] : []),
        ...(rows.some((r) => r.rate === null) ? [__('Saat ücreti olmayan kayıtlar seçilemez. Projeye ya da "Ekip ve ücretler" ekranında kişiye ücret girin.')] : []),
        ...(project && !project.taxId ? [__('Projede fatura vergisi seçilmemiş; taslak vergisiz açılır. Vergiyi projede ya da taslakta seçebilirsiniz.')] : []),
      ],
      ready: ready && canDraft,
      invoiceDate: str(ctx.body.invoiceDate) || localDate(new Date()),
      failure,
      links: { invoice: ctx.url('billing.invoice') },
    },
    status
  )
}

export const index = (ctx: HttpRequestContext) => page(ctx, str(ctx.query.projectId), null)

export async function invoice(ctx: HttpRequestContext): Promise<HttpResponse> {
  const projectId = str(ctx.body.projectId)
  const chosen = picked(ctx)
  try {
    const expenses = new Set((await ctx.queries.ask(ListBillableExpenses, { projectId })).map((r) => r.id))
    const { invoiceId } = await ctx.commands.dispatch(InvoiceTimesheets, { projectId, ids: chosen.filter((id) => !expenses.has(id)), expenseIds: chosen.filter((id) => expenses.has(id)), invoiceDate: str(ctx.body.invoiceDate) })
    return respond.redirect(`/finance/invoices/${invoiceId}`)
  } catch (error) {
    const failure = formFailure(error)
    return page(ctx, projectId, failure.fields.ids ? { ...failure, message: __('Faturalanacak en az bir kayıt seçin.') } : failure, 422)
  }
}
