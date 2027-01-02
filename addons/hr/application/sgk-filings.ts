/**
 * SGK bildirimlerinin takibi (ADR-0083): verilecek giriş, çıkış ve rapor bildirimleri istihdam ve izin kayıtlarından
 * bulunur; tabloda yalnızca verilenin satırı durur.
 */
import { NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, localDate, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetSgkFilings, RecordSgkFiling, UndoSgkFiling, type SgkFilingDto, type SgkFilingKindDto, type SgkFilingsDto } from '../contracts/index.ts'
import { addDays, isDate } from '../domain/leave.ts'
import { MIN_ABSENCE_DAYS, absenceDue, entryDue, exitDue } from '../domain/sgk.ts'
import type { EmploymentTables } from './rows.ts'
import { loadSettings } from './settings.ts'

const MANAGE = { permission: 'hr.sgk-filing.manage' } as const
const RECENT = 50
const KINDS = /^(entry|exit|absence)$/

/** Bütün bildirimler, son gününe göre; takip başlatılmadıysa undefined. */
export async function sgkFilings(t: EmploymentTables, today: string): Promise<SgkFilingDto[] | undefined> {
  const settings = await loadSettings(t.settings)
  const from = settings.sgkTrackingFrom
  if (!from) return undefined
  const [employments, employees, types, filings] = await Promise.all([t.employments.find({}), t.employees.find({}), t.leaveTypes.find({ sgk_report: 1 }), t.sgkFilings.find({})])
  const people = new Map(employees.map((e) => [e.id, e]))
  const given = new Map(filings.map((f) => [`${f.kind}:${f.source_id}`, f]))
  const reports = types.length ? await t.leaveRequests.select({ where: { status: 'approved', type_id: { in: types.map((x) => x.id) }, end_date: { from } } }) : []
  const build = (kind: SgkFilingKindDto, source: { id: string; number: string; employee_id: string }, eventDate: string, dueDate: string, open: boolean): SgkFilingDto => {
    const filing = given.get(`${kind}:${source.id}`)
    const filed = filing?.event_date === eventDate
    const person = people.get(source.employee_id)
    return {
      kind,
      sourceId: source.id,
      sourceNo: source.number,
      employeeId: source.employee_id,
      employeeNumber: person?.number ?? '',
      employeeName: person?.name ?? '',
      eventDate,
      dueDate,
      state: filed ? 'filed' : dueDate < today ? 'late' : open ? 'due' : 'upcoming',
      changed: !!filing && !filed,
      filedOn: filing?.filed_on ?? null,
      reference: filing?.reference ?? '',
    }
  }
  return [
    ...employments.filter((e) => e.start_date >= from).map((e) => build('entry', e, e.start_date, entryDue(e.start_date, settings.sgkSameDay), true)),
    ...employments.filter((e) => e.status !== 'draft' && e.end_date && e.end_date >= from).map((e) => build('exit', e, e.end_date!, exitDue(e.end_date!), e.end_date! <= today)),
    // Rapor süresi takvim günüdür; hafta sonuna yayılan kısa rapor da bildirilir.
    ...reports.filter((r) => r.end_date >= addDays(r.start_date, MIN_ABSENCE_DAYS - 1)).map((r) => build('absence', r, r.end_date, absenceDue(r.end_date), r.end_date < today)),
  ].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.employeeName.localeCompare(b.employeeName, 'tr'))
}

type Target = { kind: SgkFilingKindDto; sourceId: string }
const readTarget = (r: InputReader): Target => ({
  kind: (r.text('kind', { required: true, pattern: KINDS, patternMessage: __('listeden bir değer seçin') }) ?? '') as SgkFilingKindDto,
  sourceId: r.text('sourceId', { required: true, pattern: ID }) ?? '',
})
const resourceOf = (x: Target) => (x.kind === 'absence' ? 'hr.leave-request' : 'hr.employment')

export function sgkFilingHandlers(t: EmploymentTables) {
  const list: QueryHandlerRegistration<Record<string, never>, SgkFilingsDto> = {
    query: GetSgkFilings,
    access: MANAGE,
    async handle(_input, ctx) {
      const all = await sgkFilings(t, localDate(ctx.now()))
      return {
        started: !!all,
        pending: (all ?? []).filter((f) => f.state !== 'filed'),
        filed: (all ?? []).filter((f) => f.state === 'filed').sort((a, b) => b.filedOn!.localeCompare(a.filedOn!)).slice(0, RECENT),
      }
    },
  }
  const record: CommandHandlerRegistration<Target & { filedOn: string; reference?: string }, void> = {
    command: RecordSgkFiling,
    access: MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const target = readTarget(r)
      const filedOn = r.text('filedOn', { required: true, max: 10 }) ?? ''
      if (filedOn && !isDate(filedOn)) r.issues.push({ path: 'filedOn', message: __('geçerli bir tarih değil') })
      const reference = r.text('reference', { max: 100 }) ?? ''
      r.done()
      return { ...target, filedOn, reference }
    },
    async handle(input, ctx) {
      const today = localDate(ctx.now())
      if (input.filedOn > today) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'filedOn', message: __('gelecekte olamaz') }])
      const filing = (await sgkFilings(t, today))?.find((f) => f.kind === input.kind && f.sourceId === input.sourceId)
      if (!filing) throw new NotFoundError(__('Bildirim bulunamadı.'))
      if (filing.state === 'upcoming') throw new ValidationError(filing.kind === 'exit' ? __('Son çalışma günü gelmeden çıkış bildirilmez.') : __('Rapor bitmeden çalışılmadığı bildirilmez.'), [])
      const now = ctx.now().toISOString()
      const values = { event_date: filing.eventDate, filed_on: input.filedOn, reference: input.reference ?? '', updated_at: now }
      const before = await t.sgkFilings.lockForUpdate({ kind: input.kind, source_id: input.sourceId })
      if (before) await t.sgkFilings.updateVersioned({ id: before.id }, before.version, values)
      else await t.sgkFilings.insert({ id: ctx.newId(), company_id: ctx.companyId!, kind: input.kind, source_id: input.sourceId, ...values, version: 1, created_at: now })
      ctx.audit.resource(resourceOf(input), input.sourceId, { sgkFiledOn: { before: before?.filed_on ?? null, after: input.filedOn } })
    },
  }
  const undo: CommandHandlerRegistration<Target, void> = {
    command: UndoSgkFiling,
    access: MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const target = readTarget(r)
      r.done()
      return target
    },
    async handle(input, ctx) {
      const before = await t.sgkFilings.lockForUpdate({ kind: input.kind, source_id: input.sourceId })
      if (!before) throw new NotFoundError(__('Bildirim bulunamadı.'))
      await t.sgkFilings.delete({ id: before.id })
      ctx.audit.resource(resourceOf(input), input.sourceId, { sgkFiledOn: { before: before.filed_on, after: null } })
    },
  }
  return { queries: [list], commands: [record, undo] }
}
