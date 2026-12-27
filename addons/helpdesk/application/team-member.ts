/**
 * Ekip üyeleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateTeamMember,
  DeleteTeamMember,
  GetTeamMember,
  ListTeamMembers,
  UpdateTeamMember,
  type TeamMemberDto,
  type TeamMemberInput,
} from '../contracts/index.ts'

export type TeamMemberRow = {
  id: string
  company_id: string
  team_id: string
  user_id: string
  takes_tickets: number
  /** Sırayla atamada son aldığı bilet */
  last_assigned_at?: string | null
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'helpdesk.team-member.read' } as const
const CREATE = { permission: 'helpdesk.team-member.create' } as const
const UPDATE = { permission: 'helpdesk.team-member.update' } as const
const DELETE = { permission: 'helpdesk.team-member.delete' } as const
const RESOURCE = 'helpdesk.team-member'


export function toTeamMember(r: TeamMemberRow): TeamMemberDto {
  return {
    id: r.id,
    teamId: r.team_id,
    userId: r.user_id,
    takesTickets: r.takes_tickets === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readTeamMemberInput(r: InputReader): TeamMemberInput {
  const teamId = r.text('teamId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const userId = r.text('userId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const takesTickets = r.bool('takesTickets') ?? true
  return {
    teamId: teamId as string,
    userId: userId as string,
    takesTickets,
  }
}

const columnsOf = (input: TeamMemberInput) => ({
    team_id: input.teamId,
    user_id: input.userId,
    takes_tickets: input.takesTickets ? 1 : 0,
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/team-member-refs.ts). */
export interface TeamMemberRefs {
  teamId(id: string): Promise<unknown>
  userId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: TeamMemberRefs, input: TeamMemberInput, before?: TeamMemberRow) {
  const links = [
    { path: 'teamId', value: input.teamId, old: before?.team_id, find: refs.teamId },
    { path: 'userId', value: input.userId, old: before?.user_id, find: refs.userId },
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

export function teamMemberQueryHandlers(table: ScopedTable<TeamMemberRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, TeamMemberDto[]> = {
    query: ListTeamMembers,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toTeamMember)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, TeamMemberDto> = {
    query: GetTeamMember,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Ekip üyesi bulunamadı.'))
      return toTeamMember(row)
    },
  }
  return [list, get]
}

/** Kişi bir ekipte bir kez bulunur. */
async function assertUnique(table: ScopedTable<TeamMemberRow>, input: TeamMemberInput, id?: string) {
  const same = await table.findOne({ team_id: input.teamId, user_id: input.userId })
  if (same && same.id !== id) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'userId', message: __('kişi bu ekipte zaten var') }])
}

export function teamMemberCommandHandlers(table: ScopedTable<TeamMemberRow>, refs: TeamMemberRefs) {
  const create: CommandHandlerRegistration<TeamMemberInput, TeamMemberDto> = {
    command: CreateTeamMember,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readTeamMemberInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      await assertUnique(table, input)
      const now = ctx.now().toISOString()
      const row: TeamMemberRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toTeamMember(row)
    },
  }

  const update: CommandHandlerRegistration<TeamMemberInput & { id: string; version: number }, TeamMemberDto> = {
    command: UpdateTeamMember,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readTeamMemberInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Ekip üyesi bulunamadı.'))
      await assertRefs(refs, input, before)
      await assertUnique(table, input, before.id)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toTeamMember({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteTeamMember,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Ekip üyesi bulunamadı.'))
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
