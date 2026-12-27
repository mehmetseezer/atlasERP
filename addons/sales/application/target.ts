/**
 * Satış hedefleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateTarget,
  DeleteTarget,
  GetTarget,
  ListTargets,
  PageTargets,
  UpdateTarget,
  type TargetScope,
  type TargetDto,
  type TargetDetailDto,
  type TargetDocumentInput,
  type TargetInput,
} from '../contracts/index.ts'
import { spreadAnnual, targetProblems } from '../domain/target.ts'
import {
  findTargetLines,
  readTargetLines,
  saveTargetLines,
  type TargetLineRow,
} from './target-line.ts'

export type TargetRow = {
  id: string
  company_id: string
  scope: string
  team_id: string | null
  user_id: string | null
  year: number
  annual_revenue: string | null
  notes: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'sales.target.read' } as const
const CREATE = { permission: 'sales.target.create' } as const
const UPDATE = { permission: 'sales.target.update' } as const
const DELETE = { permission: 'sales.target.delete' } as const
const RESOURCE = 'sales.target'
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/

export function toTarget(r: TargetRow): TargetDto {
  return {
    id: r.id,
    scope: r.scope as TargetScope,
    teamId: r.team_id,
    userId: r.user_id,
    year: r.year,
    annualRevenue: r.annual_revenue,
    notes: r.notes,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readTargetInput(r: InputReader): TargetInput {
  const scope = r.text('scope', { required: true, pattern: /^(team|user)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const teamId = r.text('teamId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const userId = r.text('userId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const year = r.int('year', { required: true, min: 2000, max: 2100 })
  const annualRevenue = r.text('annualRevenue', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('annualRevenue', annualRevenue, { min: '0' })
  const notes = r.text('notes', { max: 2000 }) ?? ''
  // Koşulu sağlanmayan alan formda görünmez ve boş kaydedilir.
  const shown = {
    teamId: ['team'].includes(scope ?? ''),
    userId: ['user'].includes(scope ?? ''),
  }
  if (shown.teamId && !teamId) r.issues.push({ path: 'teamId', message: __('zorunlu') })
  if (shown.userId && !userId) r.issues.push({ path: 'userId', message: __('zorunlu') })
  return {
    scope: scope as TargetScope,
    ...(shown.teamId && teamId !== undefined ? { teamId } : {}),
    ...(shown.userId && userId !== undefined ? { userId } : {}),
    year: year as number,
    ...(annualRevenue !== undefined ? { annualRevenue } : {}),
    notes,
  }
}

const columnsOf = (input: TargetInput) => ({
    scope: input.scope,
    team_id: input.teamId ?? null,
    user_id: input.userId ?? null,
    year: input.year,
    annual_revenue: input.annualRevenue ?? null,
    notes: input.notes ?? '',
})

/** Birlikte benzersiz alanlar; biri boşsa kayıt kurala girmez. Eşzamanlı kaydı tablodaki benzersiz indeks durdurur. */
async function assertUniqueSets(table: ScopedTable<TargetRow>, input: TargetInput, selfId?: string) {
  const sets: ReadonlyArray<{ where: Partial<TargetRow>; paths: readonly string[]; message: string }> = [
    { where: { team_id: input.teamId ?? null, year: input.year }, paths: ['teamId', 'year'], message: __('aynı Ekip + Yıl ile kayıt var') },
    { where: { user_id: input.userId ?? null, year: input.year }, paths: ['userId', 'year'], message: __('aynı Kişi + Yıl ile kayıt var') },
  ]
  for (const { where, paths, message } of sets) {
    if (Object.values(where).some((v) => v === null || v === '')) continue
    const clash = await table.findOne(where)
    if (clash && clash.id !== selfId) throw new ValidationError(__('Geçersiz girdi'), paths.map((path) => ({ path, message })))
  }
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/target-refs.ts). */
export interface TargetRefs {
  teamId(id: string): Promise<unknown>
  userId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: TargetRefs, input: TargetInput, before?: TargetRow) {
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

/** Kayıt ve satırları */
async function detail(lines: ScopedTable<TargetLineRow>, row: TargetRow): Promise<TargetDetailDto> {
  return { ...toTarget(row), lines: await findTargetLines(lines, row.id) }
}

/** Belge kesinleşmeden önceki denetim: en az bir satır ve domain/target.ts içindeki kurallar. */
function assertComplete(items: Parameters<typeof targetProblems>[0]) {
  const problems = targetProblems(items)
  if (problems.length) throw new ValidationError(problems.join(' '), [])
}

/** Ay satırı girilmemişse yıllık hedef aylara dağıtılır. */
const withMonths = <T extends TargetDocumentInput>(input: T): T =>
  !input.lines.length && Number(input.annualRevenue ?? 0) > 0 ? { ...input, lines: spreadAnnual(input.annualRevenue!) } : input

export function targetQueryHandlers(table: ScopedTable<TargetRow>, lines: ScopedTable<TargetLineRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, TargetDto[]> = {
    query: ListTargets,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toTarget)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<TargetDto>> = {
    query: PageTargets,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { teamId: 'team_id', userId: 'user_id' }
      )
      return { ...found, rows: found.rows.map(toTarget) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, TargetDetailDto> = {
    query: GetTarget,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Satış hedefi bulunamadı.'))
      return detail(lines, row)
    },
  }
  return [list, page, get]
}

export function targetCommandHandlers(table: ScopedTable<TargetRow>, lines: ScopedTable<TargetLineRow>, refs: TargetRefs) {
  const create: CommandHandlerRegistration<TargetDocumentInput, TargetDetailDto> = {
    command: CreateTarget,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = { ...readTargetInput(r), lines: readTargetLines(input, r) }
      r.done()
      return value
    },
    async handle(given, ctx) {
      const input = withMonths(given)
      await assertUniqueSets(table, input)
      await assertRefs(refs, input)
      assertComplete(input.lines)
      const now = ctx.now().toISOString()
      const row: TargetRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      await saveTargetLines(lines, ctx, row.id, input.lines)
      ctx.audit.resource(RESOURCE, row.id)
      return detail(lines, row)
    },
  }

  const update: CommandHandlerRegistration<TargetDocumentInput & { id: string; version: number }, TargetDetailDto> = {
    command: UpdateTarget,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = { ...readTargetInput(r), lines: readTargetLines(input, r) }
      r.done()
      return { ...value, id, version }
    },
    async handle(given, ctx) {
      const input = withMonths(given)
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Satış hedefi bulunamadı.'))
      await assertUniqueSets(table, input, before.id)
      await assertRefs(refs, input, before)
      assertComplete(input.lines)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      await saveTargetLines(lines, ctx, before.id, input.lines)
      ctx.audit.resource(RESOURCE, before.id)
      return detail(lines, { ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteTarget,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Satış hedefi bulunamadı.'))
      try {
        await lines.delete({ target_id: row.id })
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
