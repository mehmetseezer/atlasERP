/**
 * Ödeme ve kesinti türleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateItem,
  DeleteItem,
  GetItem,
  ListItems,
  UpdateItem,
  type ItemKind,
  type ItemTaxRelief,
  type ItemAccountRole,
  DefaultItems,
  LoadDefaultItems,
  type ItemDto,
  type ItemInput,
} from '../contracts/index.ts'

export type ItemRow = {
  id: string
  company_id: string
  code: string
  name: string
  kind: string
  sgk_subject: number
  gv_subject: number
  dv_subject: number
  is_meal: number
  tax_relief: string | null
  account_role: string | null
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'payroll.item.read' } as const
const CREATE = { permission: 'payroll.item.create' } as const
const UPDATE = { permission: 'payroll.item.update' } as const
const DELETE = { permission: 'payroll.item.delete' } as const
const RESOURCE = 'payroll.item'
const CODE = /^[A-Z0-9_-]+$/

export function toItem(r: ItemRow): ItemDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    kind: r.kind as ItemKind,
    sgkSubject: r.sgk_subject === 1,
    gvSubject: r.gv_subject === 1,
    dvSubject: r.dv_subject === 1,
    isMeal: r.is_meal === 1,
    taxRelief: r.tax_relief as ItemTaxRelief | null,
    accountRole: r.account_role as ItemAccountRole | null,
    isActive: r.is_active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readItemInput(r: InputReader): ItemInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const kind = r.text('kind', { required: true, pattern: /^(earning|deduction)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const sgkSubject = r.bool('sgkSubject') ?? true
  const gvSubject = r.bool('gvSubject') ?? true
  const dvSubject = r.bool('dvSubject') ?? true
  const isMeal = r.bool('isMeal') ?? false
  const taxRelief = r.text('taxRelief', { pattern: /^(union|insurance)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const accountRole = r.text('accountRole', { pattern: /^(union|insurance|receivable|other)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const isActive = r.bool('isActive') ?? true
  // Koşulu sağlanmayan alan formda görünmez ve boş kaydedilir.
  const shown = {
    sgkSubject: ['earning'].includes(kind ?? ''),
    gvSubject: ['earning'].includes(kind ?? ''),
    dvSubject: ['earning'].includes(kind ?? ''),
    isMeal: ['earning'].includes(kind ?? ''),
    taxRelief: ['deduction'].includes(kind ?? ''),
    accountRole: ['deduction'].includes(kind ?? ''),
  }
  return {
    code,
    name,
    kind: kind as ItemKind,
    sgkSubject: shown.sgkSubject && sgkSubject,
    gvSubject: shown.gvSubject && gvSubject,
    dvSubject: shown.dvSubject && dvSubject,
    isMeal: shown.isMeal && isMeal,
    ...(shown.taxRelief && taxRelief !== undefined ? { taxRelief: taxRelief as ItemTaxRelief } : {}),
    ...(shown.accountRole && accountRole !== undefined ? { accountRole: accountRole as ItemAccountRole } : {}),
    isActive,
  }
}

const columnsOf = (input: ItemInput) => ({
    code: input.code,
    name: input.name,
    kind: input.kind,
    sgk_subject: input.sgkSubject ? 1 : 0,
    gv_subject: input.gvSubject ? 1 : 0,
    dv_subject: input.dvSubject ? 1 : 0,
    is_meal: input.isMeal ? 1 : 0,
    tax_relief: input.taxRelief ?? null,
    account_role: input.accountRole ?? null,
    is_active: input.isActive ? 1 : 0,
})

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<ItemRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

export function itemQueryHandlers(table: ScopedTable<ItemRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, ItemDto[]> = {
    query: ListItems,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toItem)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, ItemDto> = {
    query: GetItem,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Ödeme ve kesinti türü bulunamadı.'))
      return toItem(row)
    },
  }
  return [list, get]
}

export function itemCommandHandlers(table: ScopedTable<ItemRow>) {
  const create: CommandHandlerRegistration<ItemInput, ItemDto> = {
    command: CreateItem,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readItemInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      const now = ctx.now().toISOString()
      const row: ItemRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toItem(row)
    },
  }

  const update: CommandHandlerRegistration<ItemInput & { id: string; version: number }, ItemDto> = {
    command: UpdateItem,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readItemInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Ödeme ve kesinti türü bulunamadı.'))
      await assertUnique(table, input.code, before.id)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toItem({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteItem,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Ödeme ve kesinti türü bulunamadı.'))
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
    command: LoadDefaultItems,
    access: CREATE,
    async handle(_input, ctx) {
      let added = 0
      for (const seed of DefaultItems) {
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
