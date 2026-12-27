/**
 * Kıymet sınıfları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateAssetClass,
  DeleteAssetClass,
  GetAssetClass,
  ListClasses,
  UpdateAssetClass,
  type AssetClassDefaultMethod,
  AssetAccountGroupOptions,
  INTANGIBLE_GROUPS,
  type AssetAccountGroup,
  DefaultClasses,
  LoadDefaultClasses,
  type AssetClassDto,
  type AssetClassInput,
} from '../contracts/index.ts'

export type AssetClassRow = {
  id: string
  company_id: string
  code: string
  name: string
  default_life_months: number
  default_method: string
  account_role_set: string
  is_intangible: number
  notes: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'assets.asset-class.read' } as const
const CREATE = { permission: 'assets.asset-class.create' } as const
const UPDATE = { permission: 'assets.asset-class.update' } as const
const DELETE = { permission: 'assets.asset-class.delete' } as const
const RESOURCE = 'assets.asset-class'
const CODE = /^[A-Z0-9_-]+$/

/** Sınıfın hesap grubu; boş bırakılmışsa kıymetin türüne göre "diğer" grubu */
export const groupOf = (r: Pick<AssetClassRow, 'account_role_set' | 'is_intangible'>): AssetAccountGroup =>
  (r.account_role_set as AssetAccountGroup) || (r.is_intangible === 1 ? 'other_intangible' : 'other_tangible')

export function toAssetClass(r: AssetClassRow): AssetClassDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    defaultLifeMonths: r.default_life_months,
    defaultMethod: r.default_method as AssetClassDefaultMethod,
    accountRoleSet: groupOf(r),
    isIntangible: r.is_intangible === 1,
    notes: r.notes,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readAssetClassInput(r: InputReader): AssetClassInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const defaultLifeMonths = r.int('defaultLifeMonths', { required: true, min: 1, max: 1200 })
  const defaultMethod = r.text('defaultMethod', { required: true, pattern: /^(straight|declining)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const isIntangible = r.bool('isIntangible') ?? false
  const accountRoleSet = (r.text('accountRoleSet') || (isIntangible ? 'other_intangible' : 'other_tangible')) as AssetAccountGroup
  if (!AssetAccountGroupOptions.some((o) => o.value === accountRoleSet)) r.issues.push({ path: 'accountRoleSet', message: __('listeden bir değer seçin') })
  else if (INTANGIBLE_GROUPS.includes(accountRoleSet) !== isIntangible)
    r.issues.push({ path: 'accountRoleSet', message: __('{isIntangible} duran varlık grubu seçin', { isIntangible: isIntangible ? 'maddi olmayan' : 'maddi' }) })
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    code,
    name,
    defaultLifeMonths: defaultLifeMonths as number,
    defaultMethod: defaultMethod as AssetClassDefaultMethod,
    accountRoleSet,
    isIntangible,
    notes,
  }
}

const columnsOf = (input: AssetClassInput) => ({
    code: input.code,
    name: input.name,
    default_life_months: input.defaultLifeMonths,
    default_method: input.defaultMethod,
    account_role_set: input.accountRoleSet ?? '',
    is_intangible: input.isIntangible ? 1 : 0,
    notes: input.notes ?? '',
})

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends AssetClassInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'custom', message: __('alan kodu → değer nesnesi olmalı') }])
  return { ...value, custom: custom as Record<string, unknown> }
}

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<AssetClassRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

export function assetClassQueryHandlers(table: ScopedTable<AssetClassRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, AssetClassDto[]> = {
    query: ListClasses,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toAssetClass)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, AssetClassDto> = {
    query: GetAssetClass,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Kıymet sınıfı bulunamadı.'))
      return toAssetClass(row)
    },
  }
  return [list, get]
}

export function assetClassCommandHandlers(table: ScopedTable<AssetClassRow>) {
  const create: CommandHandlerRegistration<AssetClassInput, AssetClassDto> = {
    command: CreateAssetClass,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = withCustom(readAssetClassInput(r), input)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      const now = ctx.now().toISOString()
      const row: AssetClassRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      if (input.custom) await ctx.customFields.set(RESOURCE, row.id, input.custom, { complete: true })
      ctx.audit.resource(RESOURCE, row.id)
      return toAssetClass(row)
    },
  }

  const update: CommandHandlerRegistration<AssetClassInput & { id: string; version: number }, AssetClassDto> = {
    command: UpdateAssetClass,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = withCustom(readAssetClassInput(r), input)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Kıymet sınıfı bulunamadı.'))
      await assertUnique(table, input.code, before.id)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      ctx.audit.resource(RESOURCE, before.id)
      return toAssetClass({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteAssetClass,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Kıymet sınıfı bulunamadı.'))
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      await ctx.customFields.remove(RESOURCE, row.id)
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  const loadDefaults: CommandHandlerRegistration<Record<string, never>, { added: number }> = {
    command: LoadDefaultClasses,
    access: CREATE,
    async handle(_input, ctx) {
      let added = 0
      for (const seed of DefaultClasses) {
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
