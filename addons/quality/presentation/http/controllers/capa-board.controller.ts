/** Kalite · DÖF kayıtları: pano ekranı ve kartın taşınması (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { localDate, respond, type CommandDefinition, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ListCapas,
  ListCapaLinkChoices,
  GetCapa,
  CapaMachine,
  AnalyzeCapa,
  ActCapa,
  VerifyCapa,
  CloseCapa,
  ReopenCapa,
  CapaTypeOptions,
  type CapaDto,
} from '../../../contracts/index.ts'
import { formFailure, type FormFailure } from '../form-errors.ts'
import { capaViews } from './capa.controller.ts'

const PREFIX = 'capas'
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
  const [all, canCreate, canMove, baseUser] = await Promise.all([
    ctx.queries.ask(ListCapas, {}),
    ctx.can('quality.capa.create'),
    Promise.all(CapaMachine.transitions.map((t) => ctx.can(`quality.capa.${t.id}`))).then((x) => x.some(Boolean)),
    readable(() => ctx.queries.ask(ListCapaLinkChoices, { source: 'baseUser' })),
  ])
  const rows = all
  const today = localDate(new Date())
  const card = (d: CapaDto) => ({
    id: d.id,
    code: d.number || ' ',
    title: d.subject,
    href: ctx.url(`${PREFIX}.show`, { id: d.id }),
    subtitle: [labelOf(CapaTypeOptions, d.type)].filter(Boolean).join(' · '),
    ownerName: labelOf(baseUser, d.ownerId),
    initials: initials(labelOf(baseUser, d.ownerId)),
    dateLabel: dmy(d.dueOn),
    isOverdue: !!d.dueOn && d.dueOn < today,
  })
  const column = (id: string, title: string, list: readonly CapaDto[]) => ({
    id,
    title,
    items: list.map(card),
  })
  return respond.view('quality::capas/board', {
    columns: CapaMachine.states.map((s) => column(s.id, s.label, rows.filter((d) => d.status === s.id))),
    count: rows.length,
    canCreate,
    views: capaViews(ctx, 'board'),
    links: { create: ctx.url(`${PREFIX}.new`), move: canMove ? ctx.url(`${PREFIX}.board`).replace(/board$/, ':id/move') : '' },
  })
}

const refused = (f: FormFailure): HttpResponse =>
  respond.json({ error: { message: f.message, fields: f.fields } }, 422)

/** Sürüklenen kart: reddedilirse kart eski sütununa döner ve neden gösterilir. */
export async function move(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    const record = await ctx.queries.ask(GetCapa, { id: ctx.params.id! })
    // Sütun değiştirmek, iki durum arasındaki düğmeye basmaktır.
    const step = CapaMachine.transitions.find((t) => t.to === ctx.body.status && (t.from as readonly string[]).includes(record.status))
    if (!step) return refused({ message: __('Kayıt bu iki durum arasında doğrudan taşınamaz.'), fields: {} })
    if (['verify', 'close', 'reopen'].includes(step.id)) return refused({ message: __('"{label}" bilgi ister; kaydı açıp düğmeyi kullanın.', { label: step.label }), fields: {} })
    const moved = await ctx.commands.dispatch(TRANSITIONS[step.id], { id: record.id, version: record.version })
    return respond.json({ ok: true, column: moved.status })
  } catch (error) {
    return refused(formFailure(error))
  }
}

const TRANSITIONS: Readonly<Record<(typeof CapaMachine.transitions)[number]['id'], CommandDefinition<{ readonly id: string; readonly version: number }, CapaDto>>> = {
  'analyze': AnalyzeCapa,
  'act': ActCapa,
  'verify': VerifyCapa,
  'close': CloseCapa,
  'reopen': ReopenCapa,
}
