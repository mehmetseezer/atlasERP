/**
 * Ekip ve ücretler: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  type CommandHandlerRegistration,
  type HandlerContext,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import {
  CreateMember,
  DeleteMember,
  GetMember,
  ListMembers,
  UpdateMember,
  type MemberDto,
  type MemberInput,
} from '../contracts/index.ts'
import { signalMember } from './member-signals.ts'
import { visibleMember } from './access.ts'
import type { ProjectAppTables, MemberRow } from './rows.ts'

export type { MemberRow } from './rows.ts'

const READ = { permission: 'project.member.read' } as const
const CREATE = { permission: 'project.member.create' } as const
const UPDATE = { permission: 'project.member.update' } as const
const DELETE = { permission: 'project.member.delete' } as const
const RESOURCE = 'project.member'
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/

export function toMember(r: MemberRow): MemberDto {
  return {
    id: r.id,
    projectId: r.project_id,
    userId: r.user_id,
    role: r.role,
    billRate: r.bill_rate,
    costRate: r.cost_rate,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readMemberInput(r: InputReader): MemberInput {
  const projectId = r.text('projectId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const userId = r.text('userId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const role = r.text('role', { max: 200 }) ?? ''
  const billRate = r.text('billRate', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  const costRate = r.text('costRate', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  return {
    projectId: projectId as string,
    userId: userId as string,
    role,
    ...(billRate !== undefined ? { billRate } : {}),
    ...(costRate !== undefined ? { costRate } : {}),
  }
}

const columnsOf = (input: MemberInput) => ({
    project_id: input.projectId,
    user_id: input.userId,
    role: input.role ?? '',
    bill_rate: input.billRate ?? null,
    cost_rate: input.costRate ?? null,
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/member-refs.ts). */
export interface MemberRefs {
  projectId(id: string): Promise<unknown>
  userId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: MemberRefs, input: MemberInput, before?: MemberRow) {
  const links = [
    { path: 'projectId', value: input.projectId, old: before?.project_id, find: refs.projectId },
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

/** Aynı kişi ekibe bir kez girer; ücretler eksi olamaz. */
async function assertRules(t: ProjectAppTables, ctx: HandlerContext, input: MemberInput, before?: MemberRow) {
  if (!(await visibleMember(ctx, t))({ project_id: input.projectId })) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'projectId', message: __('kayıt bulunamadı') }])
  const issues: Array<{ path: string; message: string }> = []
  const twin = await t.members.findOne({ project_id: input.projectId, user_id: input.userId })
  if (twin && twin.id !== before?.id) issues.push({ path: 'userId', message: __('bu projenin ekibinde zaten var') })
  if (before && (before.project_id !== input.projectId || before.user_id !== input.userId)) issues.push({ path: 'userId', message: __('proje ve kişi değişmez; yeni ekip üyesi ekleyin') })
  for (const path of ['billRate', 'costRate'] as const) if (input[path]?.startsWith('-')) issues.push({ path, message: __('eksi olamaz') })
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}

/** Fatura bekleyen zamanı olan üye çıkarılamaz: saat ücreti üyelik kaydındadır. */
async function assertRemovable(t: ProjectAppTables, row: MemberRow) {
  const waiting = (await t.timesheets.find({ project_id: row.project_id, user_id: row.user_id })).filter((r) => r.status !== 'invoiced' && (r.status !== 'approved' || r.billable === 1))
  const project = await t.projects.findOne({ id: row.project_id })
  const open = waiting.filter((r) => r.status !== 'approved' || project?.billing_type === 'time_material').length
  if (open) throw new ValidationError(__('Kişinin bu projede sonuçlanmamış {open} zaman kaydı var; önce onaylayıp faturalayın ya da silin.', { open }), [])
}

/** Saatlik maliyet yalnızca project.cost.read izniyle görülür ve değişir (kural 6). */
const COST = 'project.cost.read'
export async function costMask(ctx: Pick<HandlerContext, 'can'>): Promise<(d: MemberDto) => MemberDto> {
  return (await ctx.can(COST)) ? (d) => d : (d) => ({ ...d, costRate: null })
}
/** İzni olmayanın kaydında maliyet eski değerinde kalır. */
const costOf = async (ctx: HandlerContext, input: MemberInput, before?: MemberRow) => ((await ctx.can(COST)) ? (input.costRate ?? null) : (before?.cost_rate ?? null))

/** Geçmişte görünen alan farkı */
export const memberChanges = (before: MemberRow, after: MemberRow) =>
  auditDiff({ ...toMember(before) }, { ...toMember(after) }, ['projectId', 'userId', 'role', 'billRate', 'costRate'])

export function memberQueryHandlers(t: ProjectAppTables) {
  const table = t.members
  const list: QueryHandlerRegistration<Record<string, never>, MemberDto[]> = {
    query: ListMembers,
    access: READ,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleMember(ctx, t)).map(toMember).map(await costMask(ctx))
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, MemberDto> = {
    query: GetMember,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleMember(ctx, t))(row)) throw new NotFoundError(__('Ekip üyesi bulunamadı.'))
      return (await costMask(ctx))(toMember(row))
    },
  }
  return [list, get]
}

export function memberCommandHandlers(t: ProjectAppTables, refs: MemberRefs) {
  const table = t.members
  const create: CommandHandlerRegistration<MemberInput, MemberDto> = {
    command: CreateMember,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readMemberInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRules(t, ctx, input)
      await assertRefs(refs, input)
      const now = ctx.now().toISOString()
      const row: MemberRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        cost_rate: await costOf(ctx, input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      await signalMember(ctx, 'create', toMember(row))
      return (await costMask(ctx))(toMember(row))
    },
  }

  const update: CommandHandlerRegistration<MemberInput & { id: string; version: number }, MemberDto> = {
    command: UpdateMember,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readMemberInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleMember(ctx, t))(before)) throw new NotFoundError(__('Ekip üyesi bulunamadı.'))
      await assertRules(t, ctx, input, before)
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), cost_rate: await costOf(ctx, input, before), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: MemberRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, memberChanges(before, after))
      await signalMember(ctx, 'update', toMember(after), toMember(before))
      return (await costMask(ctx))(toMember(after))
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteMember,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row || !(await visibleMember(ctx, t))(row)) throw new NotFoundError(__('Ekip üyesi bulunamadı.'))
      await assertRemovable(t, row)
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
