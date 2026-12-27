/** Müşteri ilişkileri · Fırsatlar: pano ekranı ve kartın taşınması (üreten: atlas make:entity). */
import { AuthorizationError, ValidationError, __, dateText, numberLocale } from '@atlas/kernel'
import { localDate, respond, sumDecimals, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ListOpportunities,
  ListStages,
  ListOpportunityLinkChoices,
  MoveOpportunity,
  type OpportunityDto,
} from '../../../contracts/index.ts'
import { formFailure, type FormFailure } from '../form-errors.ts'
import { opportunityMine, opportunityViews } from './opportunity.controller.ts'

const PREFIX = 'opportunities'
interface Option {
  readonly value: string
  readonly label: string
}
/** Bağlı kaydı görme izni olmayan kullanıcıda etiket boş kalır; ekran yine açılır. */
async function readable(load: () => Promise<Option[]>): Promise<Option[]> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}
const labelOf = (options: readonly Option[], value: string | null) => options.find((o) => o.value === value)?.label ?? ''
const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
const num = (v: string, digits = 0) => Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: digits, maximumFractionDigits: 2 })
const initials = (name: string) => name.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]!.toLocaleUpperCase('tr-TR')).join('')

export async function board(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [all, columns, canCreate, canMove, contactsPartner, baseUser] = await Promise.all([
    ctx.queries.ask(ListOpportunities, {}),
    ctx.queries.ask(ListStages, {}),
    ctx.can('crm.opportunity.create'),
    ctx.can('crm.opportunity.update'),
    readable(() => ctx.queries.ask(ListOpportunityLinkChoices, { source: 'contactsPartner' })),
    readable(() => ctx.queries.ask(ListOpportunityLinkChoices, { source: 'baseUser' })),
  ])
  const rows = opportunityMine(ctx, all).filter((d) => ['open', 'quoted'].includes(d.status))
  const today = localDate(new Date())
  const card = (d: OpportunityDto) => ({
    id: d.id,
    code: d.number || ' ',
    title: d.name,
    href: ctx.url(`${PREFIX}.show`, { id: d.id }),
    subtitle: [labelOf(contactsPartner, d.partnerId)].filter(Boolean).join(' · '),
    amount: d.expectedRevenue ?? '0',
    amountLabel: d.expectedRevenue === null ? '' : num(String(d.expectedRevenue), 2),
    ownerName: labelOf(baseUser, d.ownerId),
    initials: initials(labelOf(baseUser, d.ownerId)),
    dateLabel: dmy(d.expectedClose),
    isOverdue: !!d.expectedClose && d.expectedClose < today,
  })
  const column = (id: string, title: string, list: readonly OpportunityDto[]) => ({
    id,
    title,
    items: list.map(card),
    totalLabel: num(sumDecimals(list.map((d) => d.expectedRevenue)), 2),
    digits: 2,
  })
  const known = new Set(columns.map((s) => s.id))
  const rest = rows.filter((d) => !d.stageId || !known.has(d.stageId))
  return respond.view('crm::opportunities/board', {
    columns: [
      ...(rest.length ? [column('', __('Belirtilmemiş'), rest)] : []),
      ...[...columns].sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0)).map((s) => column(s.id, s.name, rows.filter((d) => d.stageId === s.id))),
    ],
    count: rows.length,
    canCreate,
    views: opportunityViews(ctx, 'board'),
    links: { create: ctx.url(`${PREFIX}.new`), move: canMove ? ctx.url(`${PREFIX}.board`).replace(/board$/, ':id/move') : '' },
  })
}

const refused = (f: FormFailure): HttpResponse =>
  respond.json({ error: { message: f.message, fields: f.fields } }, 422)

/** Sürüklenen kart: reddedilirse kart eski sütununa döner ve neden gösterilir. */
export async function move(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(MoveOpportunity, { id: ctx.params.id!, stageId: String(ctx.body.stageId ?? '') })
    return respond.json({ ok: true })
  } catch (error) {
    // Genel form iletisi yerine hangi alanların eksik olduğu söylenir.
    if (error instanceof ValidationError && error.message !== 'Geçersiz girdi') return refused({ ...formFailure(error), message: error.message })
    return refused(formFailure(error))
  }
}
