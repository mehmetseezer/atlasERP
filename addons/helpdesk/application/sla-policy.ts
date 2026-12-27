/**
 * SLA politikaları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateSlaPolicy,
  DeleteSlaPolicy,
  GetSlaPolicy,
  ListSlaPolicies,
  UpdateSlaPolicy,
  type SlaPolicyPriority,
  DefaultSlaPolicies,
  LoadDefaultSlaPolicies,
  type SlaPolicyDto,
  type SlaPolicyInput,
} from '../contracts/index.ts'

export type SlaPolicyRow = {
  id: string
  company_id: string
  code: string
  name: string
  priority: string | null
  category_id: string | null
  partner_group_id: string | null
  first_response_minutes: number
  resolution_minutes: number
  around_the_clock: number
  pause_on_pending: number
  active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'helpdesk.sla-policy.read' } as const
const CREATE = { permission: 'helpdesk.sla-policy.create' } as const
const UPDATE = { permission: 'helpdesk.sla-policy.update' } as const
const DELETE = { permission: 'helpdesk.sla-policy.delete' } as const
const RESOURCE = 'helpdesk.sla-policy'
/** Bir yıl */
const MAX_MINUTES = 525_600
const CODE = /^[A-Z0-9_-]+$/

export function toSlaPolicy(r: SlaPolicyRow): SlaPolicyDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    priority: r.priority as SlaPolicyPriority | null,
    categoryId: r.category_id,
    partnerGroupId: r.partner_group_id,
    firstResponseMinutes: r.first_response_minutes,
    resolutionMinutes: r.resolution_minutes,
    aroundTheClock: r.around_the_clock === 1,
    pauseOnPending: r.pause_on_pending === 1,
    active: r.active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readSlaPolicyInput(r: InputReader): SlaPolicyInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const priority = r.text('priority', { pattern: /^(low|normal|high|urgent)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const categoryId = r.text('categoryId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const partnerGroupId = r.text('partnerGroupId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const firstResponseMinutes = r.int('firstResponseMinutes', { required: true, min: 1, max: MAX_MINUTES })
  const resolutionMinutes = r.int('resolutionMinutes', { required: true, min: 1, max: MAX_MINUTES })
  if (firstResponseMinutes && resolutionMinutes && resolutionMinutes < firstResponseMinutes) r.issues.push({ path: 'resolutionMinutes', message: __('ilk yanıt süresinden kısa olamaz') })
  const aroundTheClock = r.bool('aroundTheClock') ?? false
  const pauseOnPending = r.bool('pauseOnPending') ?? true
  const active = r.bool('active') ?? true
  return {
    code,
    name,
    ...(priority !== undefined ? { priority: priority as SlaPolicyPriority } : {}),
    ...(categoryId !== undefined ? { categoryId } : {}),
    ...(partnerGroupId !== undefined ? { partnerGroupId } : {}),
    firstResponseMinutes: firstResponseMinutes as number,
    resolutionMinutes: resolutionMinutes as number,
    aroundTheClock,
    pauseOnPending,
    active,
  }
}

const columnsOf = (input: SlaPolicyInput) => ({
    code: input.code,
    name: input.name,
    priority: input.priority ?? null,
    category_id: input.categoryId ?? null,
    partner_group_id: input.partnerGroupId ?? null,
    first_response_minutes: input.firstResponseMinutes,
    resolution_minutes: input.resolutionMinutes,
    around_the_clock: input.aroundTheClock ? 1 : 0,
    pause_on_pending: input.pauseOnPending ? 1 : 0,
    active: input.active ? 1 : 0,
})

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<SlaPolicyRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/sla-policy-refs.ts). */
export interface SlaPolicyRefs {
  categoryId(id: string): Promise<unknown>
  partnerGroupId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: SlaPolicyRefs, input: SlaPolicyInput, before?: SlaPolicyRow) {
  const links = [
    { path: 'categoryId', value: input.categoryId, old: before?.category_id, find: refs.categoryId },
    { path: 'partnerGroupId', value: input.partnerGroupId, old: before?.partner_group_id, find: refs.partnerGroupId },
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

export function slaPolicyQueryHandlers(table: ScopedTable<SlaPolicyRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, SlaPolicyDto[]> = {
    query: ListSlaPolicies,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toSlaPolicy)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, SlaPolicyDto> = {
    query: GetSlaPolicy,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('SLA politikası bulunamadı.'))
      return toSlaPolicy(row)
    },
  }
  return [list, get]
}

export function slaPolicyCommandHandlers(table: ScopedTable<SlaPolicyRow>, refs: SlaPolicyRefs) {
  const create: CommandHandlerRegistration<SlaPolicyInput, SlaPolicyDto> = {
    command: CreateSlaPolicy,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readSlaPolicyInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      await assertRefs(refs, input)
      const now = ctx.now().toISOString()
      const row: SlaPolicyRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toSlaPolicy(row)
    },
  }

  const update: CommandHandlerRegistration<SlaPolicyInput & { id: string; version: number }, SlaPolicyDto> = {
    command: UpdateSlaPolicy,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readSlaPolicyInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('SLA politikası bulunamadı.'))
      await assertUnique(table, input.code, before.id)
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toSlaPolicy({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteSlaPolicy,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('SLA politikası bulunamadı.'))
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

  const loadDefaults: CommandHandlerRegistration<Record<string, never>, { added: number }> = {
    command: LoadDefaultSlaPolicies,
    access: CREATE,
    async handle(_input, ctx) {
      let added = 0
      for (const seed of DefaultSlaPolicies) {
        if (await table.findOne({ code: seed.code })) continue
        const now = ctx.now().toISOString()
        const id = ctx.newId()
        await table.insert({
          id,
          company_id: ctx.companyId!,
          ...columnsOf(seed),
          version: 1,
          created_at: now,
          updated_at: now,
        })
        ctx.audit.resource(RESOURCE, id)
        added++
      }
      return { added }
    },
  }

  return [create, update, remove, loadDefaults]
}
