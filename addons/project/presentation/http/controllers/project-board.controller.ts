/** Proje · Projeler: pano ekranı ve kartın taşınması (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ListProjects,
  ListProjectLinkChoices,
  GetProject,
  ProjectMachine,
  StartProject,
  HoldProject,
  CloseProject,
  CancelProject,
  type ProjectDto,
} from '../../../contracts/index.ts'
import { formFailure, type FormFailure } from '../form-errors.ts'
import { projectMine, projectViews } from './project.controller.ts'

const PREFIX = 'projects'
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
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
const initials = (name: string) => name.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]!.toLocaleUpperCase('tr-TR')).join('')

export async function board(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [all, canCreate, canMove, contactsPartner, baseUser] = await Promise.all([
    ctx.queries.ask(ListProjects, {}),
    ctx.can('project.project.create'),
    Promise.all(ProjectMachine.transitions.map((t) => ctx.can(`project.project.${t.id}`))).then((x) => x.some(Boolean)),
    readable(() => ctx.queries.ask(ListProjectLinkChoices, { source: 'contactsPartner' })),
    readable(() => ctx.queries.ask(ListProjectLinkChoices, { source: 'baseUser' })),
  ])
  const rows = projectMine(ctx, all)
  const today = localDate(new Date())
  const card = (d: ProjectDto) => ({
    id: d.id,
    code: d.code || ' ',
    title: d.name,
    href: ctx.url(`${PREFIX}.show`, { id: d.id }),
    subtitle: [labelOf(contactsPartner, d.partnerId)].filter(Boolean).join(' · '),
    ownerName: labelOf(baseUser, d.managerUserId),
    initials: initials(labelOf(baseUser, d.managerUserId)),
    dateLabel: dmy(d.endDate),
    isOverdue: !!d.endDate && d.endDate < today,
  })
  const column = (id: string, title: string, list: readonly ProjectDto[]) => ({
    id,
    title,
    items: list.map(card),
  })
  return respond.view('project::projects/board', {
    columns: ProjectMachine.states.filter((s) => (['draft', 'active', 'on_hold'] as string[]).includes(s.id)).map((s) => column(s.id, s.label, rows.filter((d) => d.status === s.id))),
    count: rows.length,
    canCreate,
    views: projectViews(ctx, 'board'),
    links: { create: ctx.url(`${PREFIX}.new`), move: canMove ? ctx.url(`${PREFIX}.board`).replace(/board$/, ':id/move') : '' },
  })
}

const refused = (f: FormFailure): HttpResponse =>
  respond.json({ error: { message: f.message, fields: f.fields } }, 422)

/** Sürüklenen kart: reddedilirse kart eski sütununa döner ve neden gösterilir. */
export async function move(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    const record = await ctx.queries.ask(GetProject, { id: ctx.params.id! })
    // Sütun değiştirmek, iki durum arasındaki düğmeye basmaktır.
    const step = ProjectMachine.transitions.find((t) => t.to === ctx.body.status && (t.from as readonly string[]).includes(record.status))
    if (!step) return refused({ message: __('Kayıt bu iki durum arasında doğrudan taşınamaz.'), fields: {} })
    const moved = await ctx.commands.dispatch(TRANSITIONS[step.id], { id: record.id, version: record.version })
    return respond.json({ ok: true, column: moved.status })
  } catch (error) {
    return refused(formFailure(error))
  }
}

const TRANSITIONS = {
  'start': StartProject,
  'hold': HoldProject,
  'close': CloseProject,
  'cancel': CancelProject,
} as const
