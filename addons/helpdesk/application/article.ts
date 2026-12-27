/**
 * Makaleler: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __, translated } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  openStates,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateArticle,
  DeleteArticle,
  GetArticle,
  ListArticles,
  PageArticles,
  UpdateArticle,
  PublishArticle,
  ArchiveArticle,
  ArticleMachine,
  type ArticleStatus,
  type ArticleDto,
  type ArticleInput,
} from '../contracts/index.ts'

export type ArticleRow = {
  id: string
  company_id: string
  number: string
  title: string
  category_id: string | null
  body: string
  is_public: number
  helpful_count: number
  status: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'helpdesk.article.read' } as const
const CREATE = { permission: 'helpdesk.article.create' } as const
const UPDATE = { permission: 'helpdesk.article.update' } as const
const DELETE = { permission: 'helpdesk.article.delete' } as const
const RESOURCE = 'helpdesk.article'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const ArticleSequence = translated({
  code: RESOURCE,
  pattern: 'BLG-{SEQ:5}',
  reset: 'never',
  label: 'Makale',
} as const)


export function toArticle(r: ArticleRow): ArticleDto {
  return {
    id: r.id,
    number: r.number,
    title: r.title,
    categoryId: r.category_id,
    body: r.body,
    isPublic: r.is_public === 1,
    helpfulCount: r.helpful_count,
    status: r.status as ArticleStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readArticleInput(r: InputReader): ArticleInput {
  const title = r.text('title', { required: true, max: 200 }) ?? ''
  const categoryId = r.text('categoryId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const body = r.text('body', { required: true, max: 20_000 }) ?? ''
  const isPublic = r.bool('isPublic') ?? false
  return {
    title,
    ...(categoryId !== undefined ? { categoryId } : {}),
    body,
    isPublic,
  }
}

const columnsOf = (input: ArticleInput) => ({
    title: input.title,
    category_id: input.categoryId ?? null,
    body: input.body,
    is_public: input.isPublic ? 1 : 0,
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/article-refs.ts). */
export interface ArticleRefs {
  categoryId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: ArticleRefs, input: ArticleInput, before?: ArticleRow) {
  const links = [
    { path: 'categoryId', value: input.categoryId, old: before?.category_id, find: refs.categoryId },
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

/** Geçmişte görünen alan farkı */
export const articleChanges = (before: ArticleRow, after: ArticleRow) =>
  auditDiff({ ...toArticle(before) }, { ...toArticle(after) }, ['title', 'categoryId', 'body', 'isPublic', 'status'])

const statusLabel = (id: string) => ArticleMachine.states.find((st) => st.id === id)?.label ?? id

function assertEditable(row: ArticleRow) {
  if (!(ArticleMachine.editable as readonly string[]).includes(row.status))
    throw new ValidationError(__('"{status}" durumundaki kayıt değiştirilemez.', { status: statusLabel(row.status) }), [])
}

/** Silme yalnızca başlangıç durumunda. */
function assertDeletable(row: ArticleRow) {
  if (row.status !== ArticleMachine.initial)
    throw new ValidationError(__('Yalnızca "{initial}" durumundaki kayıt silinebilir (şu an: {status}).', { initial: statusLabel(ArticleMachine.initial), status: statusLabel(row.status) }), [])
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  table: ScopedTable<ArticleRow>,
  command: CommandHandlerRegistration<{ id: string; version: number }, ArticleDto>['command'],
  id: (typeof ArticleMachine.transitions)[number]['id']
): CommandHandlerRegistration<{ id: string; version: number }, ArticleDto> {
  const step = ArticleMachine.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: `helpdesk.article.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id: recordId, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Makale bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      const patch = { status: step.to, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: ArticleRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, articleChanges(before, after))
      return toArticle(after)
    },
  }
}

export function articleQueryHandlers(table: ScopedTable<ArticleRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, ArticleDto[]> = {
    query: ListArticles,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toArticle)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<ArticleDto>> = {
    query: PageArticles,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }], open: [{ status: { in: openStates(ArticleMachine) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { number: 'number', title: 'title', categoryId: 'category_id' }
      )
      return { ...found, rows: found.rows.map(toArticle) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, ArticleDto> = {
    query: GetArticle,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Makale bulunamadı.'))
      return toArticle(row)
    },
  }
  return [list, page, get]
}

export function articleCommandHandlers(table: ScopedTable<ArticleRow>, refs: ArticleRefs) {
  const create: CommandHandlerRegistration<ArticleInput, ArticleDto> = {
    command: CreateArticle,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readArticleInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const now = ctx.now().toISOString()
      const row: ArticleRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(ArticleSequence.code),
        ...columnsOf(input),
        helpful_count: 0,
        status: ArticleMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toArticle(row)
    },
  }

  const update: CommandHandlerRegistration<ArticleInput & { id: string; version: number }, ArticleDto> = {
    command: UpdateArticle,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readArticleInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Makale bulunamadı.'))
      assertEditable(before)
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: ArticleRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, articleChanges(before, after))
      return toArticle(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteArticle,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Makale bulunamadı.'))
      assertDeletable(row)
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

  return [create, update, remove, transition(table, PublishArticle, 'publish'), transition(table, ArchiveArticle, 'archive')]
}
