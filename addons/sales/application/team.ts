/**
 * Satış ekipleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  ID,
  InputReader,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateTeam,
  DeleteTeam,
  GetTeam,
  ListTeams,
  PageTeams,
  UpdateTeam,
  type TeamDto,
  type TeamDetailDto,
  type TeamDocumentInput,
  type TeamInput,
} from '../contracts/index.ts'
import { teamProblems } from '../domain/team.ts'
import {
  assertTeamLineRefs,
  findTeamLines,
  readTeamLines,
  saveTeamLines,
  type TeamLineRefs,
  type TeamLineRow,
} from './team-line.ts'

export type TeamRow = {
  id: string
  company_id: string
  code: string
  name: string
  leader_id: string | null
  active: number
  notes: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'sales.team.read' } as const
const CREATE = { permission: 'sales.team.create' } as const
const UPDATE = { permission: 'sales.team.update' } as const
const DELETE = { permission: 'sales.team.delete' } as const
const RESOURCE = 'sales.team'
const CODE = /^[A-Z0-9_-]+$/

export function toTeam(r: TeamRow): TeamDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    leaderId: r.leader_id,
    active: r.active === 1,
    notes: r.notes,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readTeamInput(r: InputReader): TeamInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const leaderId = r.text('leaderId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const active = r.bool('active') ?? true
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    code,
    name,
    ...(leaderId !== undefined ? { leaderId } : {}),
    active,
    notes,
  }
}

const columnsOf = (input: TeamInput) => ({
    code: input.code,
    name: input.name,
    leader_id: input.leaderId ?? null,
    active: input.active ? 1 : 0,
    notes: input.notes ?? '',
})

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<TeamRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/team-refs.ts). */
export interface TeamRefs {
  leaderId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: TeamRefs, input: TeamInput, before?: TeamRow) {
  const links = [
    { path: 'leaderId', value: input.leaderId, old: before?.leader_id, find: refs.leaderId },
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

/** Kayıt ve satırları */
async function detail(lines: ScopedTable<TeamLineRow>, row: TeamRow): Promise<TeamDetailDto> {
  return { ...toTeam(row), lines: await findTeamLines(lines, row.id) }
}

/** Belge kesinleşmeden önceki denetim: en az bir satır ve domain/team.ts içindeki kurallar. */
function assertComplete(items: Parameters<typeof teamProblems>[0]) {
  const problems = teamProblems(items)
  if (problems.length) throw new ValidationError(problems.join(' '), [])
}

/** Bir kişi tek ekiptedir; satışı ve hedefi iki ekipte birden sayılmaz. */
async function assertMembers(table: ScopedTable<TeamRow>, lines: ScopedTable<TeamLineRow>, input: TeamDocumentInput, selfId?: string) {
  const issues: Array<{ path: string; message: string }> = []
  const seen = new Set<string>()
  for (const [i, { userId }] of input.lines.entries()) {
    const path = `lines.${i}.userId`
    if (seen.has(userId)) issues.push({ path, message: __('bu kişi listede iki kez var') })
    seen.add(userId)
    const other = await lines.findOne({ user_id: userId })
    if (other && other.team_id !== selfId)
      issues.push({ path, message: __('bu kişi {name} ekibinde', { name: (await table.findOne({ id: other.team_id }))?.name ?? __('başka bir') }) })
  }
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}

export function teamQueryHandlers(table: ScopedTable<TeamRow>, lines: ScopedTable<TeamLineRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, TeamDto[]> = {
    query: ListTeams,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toTeam)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<TeamDto>> = {
    query: PageTeams,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['code', 'asc']] },
        grid,
        { code: 'code', name: 'name', leaderId: 'leader_id' }
      )
      return { ...found, rows: found.rows.map(toTeam) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, TeamDetailDto> = {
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
      if (!row) throw new NotFoundError(__('Satış ekibi bulunamadı.'))
      return detail(lines, row)
    },
  }
  return [list, page, get]
}

export function teamCommandHandlers(table: ScopedTable<TeamRow>, lines: ScopedTable<TeamLineRow>, refs: TeamRefs, lineRefs: TeamLineRefs) {
  const create: CommandHandlerRegistration<TeamDocumentInput, TeamDetailDto> = {
    command: CreateTeam,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = { ...readTeamInput(r), lines: readTeamLines(input, r) }
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      await assertRefs(refs, input)
      await assertTeamLineRefs(lineRefs, input.lines)
      await assertMembers(table, lines, input)
      assertComplete(input.lines)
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
      await saveTeamLines(lines, ctx, row.id, input.lines)
      ctx.audit.resource(RESOURCE, row.id)
      return detail(lines, row)
    },
  }

  const update: CommandHandlerRegistration<TeamDocumentInput & { id: string; version: number }, TeamDetailDto> = {
    command: UpdateTeam,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = { ...readTeamInput(r), lines: readTeamLines(input, r) }
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Satış ekibi bulunamadı.'))
      await assertUnique(table, input.code, before.id)
      await assertRefs(refs, input, before)
      await assertTeamLineRefs(lineRefs, input.lines, await lines.find({ team_id: before.id }))
      await assertMembers(table, lines, input, before.id)
      assertComplete(input.lines)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      await saveTeamLines(lines, ctx, before.id, input.lines)
      ctx.audit.resource(RESOURCE, before.id)
      return detail(lines, { ...before, ...patch, version })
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
      if (!row) throw new NotFoundError(__('Satış ekibi bulunamadı.'))
      try {
        await lines.delete({ team_id: row.id })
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
