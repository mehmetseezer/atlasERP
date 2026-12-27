/**
 * Siparişten proje (Modül Kitapçığı project, kabul 4): hizmet satırı olan sipariş onaylanınca proje açılır. Ayar
 * kapalıysa ya da sipariş için proje zaten varsa bir şey yapılmaz. Bedel satış siparişinden faturalanır.
 */
import { AuthorizationError, sourceText } from '@atlas/kernel'
import { defineCommand, type CommandHandlerRegistration } from '@atlas/sdk'
import { ProjectCurrencyCodeOptions, ProjectMachine } from '../contracts/index.ts'
import { signalProject } from './project-signals.ts'
import { toProject } from './project.ts'
import type { ProjectAppTables, ProjectRow } from './rows.ts'
import { loadSettings } from './settings.ts'

export interface OrderServices {
  readonly orderNo: string
  readonly customerId: string
  readonly customerName: string
  readonly currencyCode: string
  /** Hizmet satırlarının vergi hariç toplamı */
  readonly amount: string
  readonly services: readonly string[]
  /** Satış temsilcisi; yoksa siparişi onaylayan */
  readonly managerUserId: string
}
/** Yalnızca olay tüketicisi çağırır. */
export const CreateProjectFromOrder = defineCommand<OrderServices, { readonly projectId: string | null }>('project.create-project-from-order.v1')

/** Proje kodu sipariş numarasından gelir; kullanılıyorsa sonuna sıra eklenir. */
async function freeCode(t: ProjectAppTables, orderNo: string): Promise<string> {
  const base = orderNo.toUpperCase().replace(/[^A-Z0-9_-]+/g, '-').slice(0, 26)
  for (let i = 1; ; i++) {
    const code = i === 1 ? base : `${base}-${i}`
    if (!(await t.projects.findOne({ code }))) return code
  }
}

export function orderProjectCommandHandlers(t: ProjectAppTables) {
  const create: CommandHandlerRegistration<OrderServices, { projectId: string | null }> = {
    command: CreateProjectFromOrder,
    access: { permission: 'project.project.create' },
    async handle(input, ctx) {
      if (ctx.principal?.kind !== 'system') throw new AuthorizationError(sourceText('Bu işlem yalnızca sipariş olayına açıktır.'))
      if (!(await loadSettings(t.settings)).projectFromOrder) return { projectId: null }
      const existing = await t.projects.findOne({ sales_order_ref: input.orderNo })
      if (existing) return { projectId: existing.id }
      if (!ProjectCurrencyCodeOptions.some((o) => o.value === input.currencyCode)) {
        await ctx.notifications.notify([input.managerUserId], {
          kind: 'project.order-project-skipped',
          title: sourceText('Siparişten proje açılamadı'),
          body: sourceText('{orderNo}: projeler {currencyCode} para biriminde açılamıyor', { orderNo: input.orderNo, currencyCode: input.currencyCode }),
          link: '/project/projects/new',
          includeActor: true,
        })
        return { projectId: null }
      }
      const now = ctx.now().toISOString()
      const row: ProjectRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        code: await freeCode(t, input.orderNo),
        name: `${input.customerName} · ${input.services[0]}`.slice(0, 200),
        partner_id: input.customerId,
        billing_type: 'fixed',
        manager_user_id: input.managerUserId,
        privacy: 'team',
        start_date: null,
        end_date: null,
        budget_hours: null,
        budget_amount: null,
        contract_amount: input.amount,
        currency_code: input.currencyCode,
        hourly_rate: null,
        tax_id: null,
        description: sourceText('{orderNo} siparişindeki hizmetler: {services}', { orderNo: input.orderNo, services: input.services.join(', ') }).slice(0, 2000),
        sales_order_ref: input.orderNo,
        status: ProjectMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await t.projects.insert(row)
      ctx.audit.resource('project.project', row.id)
      await signalProject(ctx, 'create', toProject(row))
      return { projectId: row.id }
    },
  }
  return [create]
}
