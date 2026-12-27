/**
 * Ekipler: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  ID,
  InputReader,
  type CommandHandlerRegistration,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateTeam,
  DeleteTeam,
  GetTeam,
  ListTeams,
  UpdateTeam,
  type TeamAssignment,
  type TeamDto,
  type TeamInput,
} from '../contracts/index.ts'
import { TIME } from '../domain/sla.ts'

export type TeamRow = {
  id: string
  company_id: string
  name: string
  lead_user_id: string | null
  assignment: string
  work_start: string
  work_end: string
  active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'helpdesk.team.read' } as const
const CREATE = { permission: 'helpdesk.team.create' } as const
const UPDATE = { permission: 'helpdesk.team.update' } as const
const DELETE = { permission: 'helpdesk.team.delete' } as const
const RESOURCE = 'helpdesk.team'


export function toTeam(r: TeamRow): TeamDto {
  return {
    id: r.id,
    name: r.name,
    leadUserId: r.lead_user_id,
    assignment: r.assignment as TeamAssignment,
    workStart: r.work_start,
    workEnd: r.work_end,
    active: r.active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readTeamInput(r: InputReader): TeamInput {
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const leadUserId = r.text('leadUserId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const assignment = r.text('assignment', { required: true, pattern: /^(manual|round_robin|least_loaded)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const workStart = r.text('workStart', { required: true, pattern: TIME, patternMessage: __('SS:DD biçiminde saat (ör. 09:00)') }) ?? ''
  const workEnd = r.text('workEnd', { required: true, pattern: TIME, patternMessage: __('SS:DD biçiminde saat (ör. 18:00)') }) ?? ''
  if (TIME.test(workStart) && TIME.test(workEnd) && workEnd <= workStart) r.issues.push({ path: 'workEnd', message: __('başlangıçtan sonra olmalı') })
  const active = r.bool('active') ?? true
  return {
    name,
    ...(leadUserId !== undefined ? { leadUserId } : {}),
    assignment: assignment as TeamAssignment,
    workStart,
    workEnd,
    active,
  }
}

const columnsOf = (input: TeamInput) => ({
    name: input.name,
    lead_user_id: input.leadUserId ?? null,
    assignment: input.assignment,
    work_start: input.workStart,
    work_end: input.workEnd,
    active: input.active ? 1 : 0,
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/team-refs.ts). */
export interface TeamRefs {
  leadUserId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: TeamRefs, input: TeamInput, before?: TeamRow) {
  const links = [
    { path: 'leadUserId', value: input.leadUserId, old: before?.lead_user_id, find: refs.leadUserId },
  ]
  const issues: Array<{ path: string; message: string }> = []
  for (const { path, value, old, find } of links) {
    if (!value || value === old) continue
    const found = await find(value).catch((error: unknown) => {
      if (error instanceof NotFoundError) return undefined
      throw error
    })
    if (!found) issues.push({ path, message: __('kayıt bulunamadı') })
  }
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}

export function teamQueryHandlers(table: ScopedTable<TeamRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, TeamDto[]> = {
    query: ListTeams,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['name', 'asc']] })).map(toTeam)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, TeamDto> = {
    query: GetTeam,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Ekip bulunamadı.'))
      return toTeam(row)
    },
  }
  return [list, get]
}

export function teamCommandHandlers(table: ScopedTable<TeamRow>, refs: TeamRefs) {
  const create: CommandHandlerRegistration<TeamInput, TeamDto> = {
    command: CreateTeam,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readTeamInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const now = ctx.now().toISOString()
      const row: TeamRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toTeam(row)
    },
  }

  const update: CommandHandlerRegistration<TeamInput & { id: string; version: number }, TeamDto> = {
    command: UpdateTeam,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readTeamInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Ekip bulunamadı.'))
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toTeam({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteTeam,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Ekip bulunamadı.'))
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove]
}
