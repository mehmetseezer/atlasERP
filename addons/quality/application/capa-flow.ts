/** DÖF düğmelerinin kuralları: aksiyonlar bitmeden doğrulama yok, etkisizse aksiyona dönülür (kabul 5). */
import { AuthorizationError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, localDate, type CommandHandlerRegistration, type HandlerContext } from '@atlas/sdk'
import { OpenNcrCapa } from '../contracts/index.ts'
import type { QualityDeps } from './deps.ts'
import type { CapaRow } from './rows.ts'
import { loadSettings } from './settings.ts'

const DAY = 86_400_000

export async function applyCapaStep(deps: QualityDeps, ctx: HandlerContext, step: string, row: CapaRow, asked: Partial<CapaRow>): Promise<Partial<CapaRow>> {
  const today = localDate(ctx.now())
  if (step === 'verify') {
    const actions = await deps.t.capaActions.find({ capa_id: row.id })
    if (!actions.length) throw new ValidationError(__('Doğrulamadan önce en az bir aksiyon girin.'), [])
    const open = actions.filter((a) => !a.done_on).length
    if (open) throw new ValidationError(__('{open} aksiyon tamamlanmadı; etkinlik doğrulaması aksiyonlar bitince başlar.', { open }), [])
    const days = (await loadSettings(deps.t.settings)).verifyDays
    return { check_on: asked.check_on ?? new Date(Date.parse(today) + days * DAY).toISOString().slice(0, 10), effective: null, check_note: '' }
  }
  if (step === 'close') return { effective: 'yes', closed_on: today }
  if (step === 'reopen') return { effective: 'no' }
  return {}
}

/** Doğrulamadaki ya da kapanmış DÖF'e aksiyon eklenmez, biten aksiyon geri açılmaz. */
export async function assertCapaTakesActions(deps: QualityDeps, capaId: string): Promise<void> {
  const capa = await deps.t.capas.findOne({ id: capaId })
  if (capa?.status === 'verification' || capa?.status === 'closed')
    throw new ValidationError(__('{number} {status}; aksiyonları değiştirilemez.', { number: capa.number, status: capa.status === 'closed' ? __('kapanmış') : __('doğrulama aşamasında') }), [])
}

/** Uygunsuzluğun bilgileriyle DÖF açar; ikisi aynı işlemde bağlanır. */
export function openNcrCapaHandler(deps: QualityDeps, createCapa: CommandHandlerRegistration<never, { readonly id: string }>): CommandHandlerRegistration<{ readonly id: string }, { readonly capaId: string }> {
  return {
    command: OpenNcrCapa,
    access: createCapa.access,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle({ id }, ctx) {
      if (!(await ctx.can('quality.ncr.update'))) throw new AuthorizationError(__('Uygunsuzluğa DÖF bağlamak için uygunsuzluk düzenleme izni gerekir.'))
      const ncr = await deps.t.ncrs.lockForUpdate({ id })
      if (!ncr) throw new NotFoundError(__('Uygunsuzluk bulunamadı.'))
      if (ncr.capa_id) throw new ValidationError(__('Bu uygunsuzluğun DÖF kaydı zaten var.'), [])
      const owner = ncr.responsible_id ?? ctx.principal?.userId
      if (!owner) throw new ValidationError(__('Önce uygunsuzluğun sorumlusunu seçin.'), [])
      const input = createCapa.validate!({ subject: `${ncr.number} ${ncr.subject}`.slice(0, 200), type: 'corrective', ownerId: owner, problem: ncr.description || ncr.subject, analysisMethod: 'five_why' })
      const capa = await createCapa.handle(input, ctx)
      await deps.t.ncrs.updateVersioned({ id }, ncr.version, { capa_id: capa.id, updated_at: ctx.now().toISOString() })
      ctx.audit.resource('quality.ncr', id, { capaId: { before: null, after: capa.id } })
      return { capaId: capa.id }
    },
  }
}
