/** Proje · Zaman ve masraf faturalama: onaylı kayıtlardan satış faturası taslağı (Modül Kitapçığı project, kabul 1). */
import { __ } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { CanInvoiceTime, GetProject, InvoiceTimesheets, ListBillableExpenses, ListBillableTime, ListProjectHealth, ListProjects, ProjectBillingTypeOptions } from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { tabUrl } from '../place.ts'
import { dmy, hourText, moneyText, partnerNames, personNames, picked, taskNames } from '../time-view.ts'

const typeLabel = (type: string) => ProjectBillingTypeOptions.find((o) => o.value === type)?.label ?? ''

/** Bütün projelerin faturaya hazır tutarı. Zaman ve malzeme burada hazırlanır; kilometre taşı ve hakediş projenin Faturalama sekmesindedir. */
async function queue(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [projects, health, customers] = await Promise.all([ctx.queries.ask(ListProjects, {}), ctx.queries.ask(ListProjectHealth, {}), partnerNames(ctx)])
  const byId = new Map(health.map((h) => [h.projectId, h]))
  const rows = projects.flatMap((p) => {
    const h = byId.get(p.id)
    const codes = new Set(h?.signals.map((s) => s.code))
    if (!h || (!codes.has('ready-to-invoice') && !codes.has('rate-missing'))) return []
    const timed = p.billingType === 'time_material'
    return [{
      href: tabUrl(ctx, p.id, 'billing'),
      name: `${p.code} · ${p.name}`,
      customer: customers(p.partnerId),
      type: typeLabel(p.billingType),
      amount: moneyText(h.budget.unbilledAmount, p.currencyCode),
      unrated: codes.has('rate-missing') ? tabUrl(ctx, p.id, 'team') : '',
      action: !codes.has('ready-to-invoice') ? null : timed ? { text: __('Fatura hazırla'), href: `${ctx.url('billing.index')}?projectId=${p.id}` } : { text: __('Faturalamaya geç'), href: tabUrl(ctx, p.id, 'billing') },
    }]
  })
  return respond.view('project::billing-queue', { rows })
}

async function page(ctx: HttpRequestContext, projectId: string, failure: FormFailure | null, status = 200): Promise<HttpResponse> {
  const [all, costs, project, ready, canDraft] = await Promise.all([
    ctx.queries.ask(ListBillableTime, { projectId }),
    ctx.queries.ask(ListBillableExpenses, { projectId }),
    ctx.queries.ask(GetProject, { id: projectId }),
    ctx.queries.ask(CanInvoiceTime, {}),
    ctx.can('finance.invoice.create'),
  ])
  const rows = all
  const [task, person] = await Promise.all([taskNames(ctx), personNames(ctx)])
  const chosen = new Set(picked(ctx))
  return respond.view(
    'project::billing',
    {
      project: { id: project.id, code: project.code, title: `${project.code} · ${project.name}` },
      rows: rows.map((r) => ({
        id: r.id,
        href: ctx.url('timesheets.show', { id: r.id }),
        rated: r.rate !== null,
        checked: failure ? chosen.has(r.id) : r.rate !== null,
        cells: [dmy(r.workDate), person(r.userId), task(r.taskId), r.description, hourText(r.hours), r.rate === null ? __('Ücret yok') : moneyText(r.rate, r.currencyCode), moneyText(r.amount, r.currencyCode)],
      })),
      expenses: costs.map((r) => ({
        id: r.id,
        href: ctx.url('expenses.show', { id: r.id }),
        checked: failure ? chosen.has(r.id) : true,
        cells: [dmy(r.spentOn), r.description, r.documentNo, moneyText(r.amount, r.currencyCode)],
      })),
      warnings: [
        ...(ready ? [] : [__('Fatura açmak için Finans modülü kurulu ve etkin olmalı.')]),
        ...(ready && !canDraft ? [__('Fatura taslağı açmak için Finans modülünde fatura oluşturma izni gerekir.')] : []),
        ...(rows.some((r) => r.rate === null) ? [__('Saat ücreti olmayan kayıtlar seçilemez. Projeye ya da Ekip sekmesinde kişiye ücret girin.')] : []),
        ...(!project.taxId ? [__('Projede fatura vergisi seçilmemiş; taslak vergisiz açılır. Vergiyi projede ya da taslakta seçebilirsiniz.')] : []),
      ],
      ready: ready && canDraft,
      invoiceDate: str(ctx.body.invoiceDate) || localDate(new Date()),
      failure,
      links: { invoice: ctx.url('billing.invoice'), queue: ctx.url('billing.index'), show: ctx.url('projects.show', { id: project.id }), projects: ctx.url('projects.index'), back: tabUrl(ctx, project.id, 'billing') },
    },
    status
  )
}

export const index = (ctx: HttpRequestContext) => (str(ctx.query.projectId) ? page(ctx, str(ctx.query.projectId), null) : queue(ctx))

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
