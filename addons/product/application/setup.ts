/**
 * Kurulum: kategori ağacı ve özellikler (Modül Kitapçığı product, "Varlıklar").
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  ID,
  InputReader,
  type CommandHandlerRegistration,
  type HandlerContext,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import {
  CreateAttribute,
  CreateCategory,
  GetCategory,
  ListAttributes,
  ListCategories,
  UpdateAttribute,
  UpdateCategory,
  type AttributeDisplayDto,
  type AttributeDto,
  type AttributeInput,
  type CategoryDto,
  type CategoryInput,
} from '../contracts/index.ts'
import { ATTRIBUTE_DISPLAYS, VALUE_CODE } from '../domain/product.ts'
import { READ, SETTINGS, opt, type ProductDeps } from './deps.ts'
import type { AttributeRow, AttributeValueRow, CategoryRow } from './rows.ts'

const CATEGORY_CODE = /^[A-Z0-9][A-Z0-9._-]{0,29}$/
const HEX = /^#[0-9a-fA-F]{6}$/

// --- Kategoriler -----------------------------------------------------------------------------

export function categoryPaths(rows: readonly CategoryRow[]): Map<string, string> {
  const byId = new Map(rows.map((r) => [r.id, r]))
  const paths = new Map<string, string>()
  const pathOf = (row: CategoryRow, seen: Set<string>): string => {
    const known = paths.get(row.id)
    if (known) return known
    const parent = row.parent_id ? byId.get(row.parent_id) : undefined
    const path =
      parent && !seen.has(parent.id) ? `${pathOf(parent, new Set([...seen, row.id]))} / ${row.name}` : row.name
    paths.set(row.id, path)
    return path
  }
  for (const r of rows) pathOf(r, new Set())
  return paths
}

function readCategory(r: InputReader): CategoryInput {
  const code = r.text('code', { required: true, max: 30 })?.toUpperCase() ?? ''
  if (code && !CATEGORY_CODE.test(code))
    r.issues.push({ path: 'code', message: __('büyük harf, rakam, . - _ (en çok 30)') })
  return {
    code,
    name: r.text('name', { required: true, max: 120 }) ?? '',
    ...opt('parentId', r.text('parentId', { pattern: ID })),
    ...opt('defaultTaxGroupId', r.text('defaultTaxGroupId', { pattern: ID })),
  }
}

async function toCategories(deps: ProductDeps): Promise<CategoryDto[]> {
  const [rows, templates] = await Promise.all([deps.t.categories.find({}), deps.t.templates.find({})])
  const paths = categoryPaths(rows)
  return rows
    .map((c) => ({
      id: c.id,
      code: c.code,
      name: c.name,
      parentId: c.parent_id,
      defaultTaxGroupId: c.default_tax_group_id,
      path: paths.get(c.id) ?? c.name,
      productCount: templates.filter((t) => t.category_id === c.id).length,
      version: c.version,
    }))
    .sort((a, b) => a.path.localeCompare(b.path, 'tr'))
}

async function checkCategory(deps: ProductDeps, input: CategoryInput, selfId?: string): Promise<void> {
  const same = await deps.t.categories.findOne({ code: input.code })
  if (same && same.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod başka bir kategoride kullanılıyor') }])
  if (input.defaultTaxGroupId && !(await deps.t.taxGroups.findOne({ id: input.defaultTaxGroupId })))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'defaultTaxGroupId', message: __('listede yok') }])
  if (!input.parentId) return
  const rows = await deps.t.categories.find({})
  const byId = new Map(rows.map((r) => [r.id, r]))
  if (!byId.has(input.parentId))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'parentId', message: __('listede yok') }])
  // Döngü: kendisi ya da alt kategorisi üst olarak seçilemez.
  for (let at: string | null = input.parentId; at; at = byId.get(at)?.parent_id ?? null)
    if (at === selfId)
      throw new ValidationError(__('Geçersiz girdi'), [
        { path: 'parentId', message: __('kategori kendisinin ya da alt kategorisinin altına taşınamaz') },
      ])
}

// --- Özellikler ------------------------------------------------------------------------------

function readAttribute(r: InputReader, input: unknown): AttributeInput {
  const display = r.text('display') || 'select'
  if (!ATTRIBUTE_DISPLAYS.includes(display as AttributeDisplayDto))
    r.issues.push({ path: 'display', message: __('geçersiz değer') })
  const raw = input && typeof input === 'object' ? (input as { values?: unknown }).values : undefined
  const values: Array<{ id?: string; code: string; name: string; colorHex?: string }> = []
  if (!Array.isArray(raw) || raw.length === 0) r.issues.push({ path: 'values', message: __('en az bir değer girin') })
  else if (raw.length > 200) r.issues.push({ path: 'values', message: __('en çok 200 değer') })
  else
    raw.forEach((item, i) => {
      const v = new InputReader(item)
      const code = v.text('code', { required: true, max: 20 })?.toUpperCase() ?? ''
      if (code && !VALUE_CODE.test(code)) v.issues.push({ path: 'code', message: __('büyük harf, rakam, - _ (en çok 20)') })
      const value = {
        ...opt('id', v.text('id', { pattern: ID })),
        code,
        name: v.text('name', { required: true, max: 60 }) ?? '',
        ...opt('colorHex', v.text('colorHex', { pattern: HEX, patternMessage: '#RRGGBB' })),
      }
      if (values.some((o) => o.code === code)) v.issues.push({ path: 'code', message: __('aynı kod iki kez girildi') })
      r.absorb(`values[${i}]`, v)
      values.push(value)
    })
  const sequence = r.int('sequence', { min: 0, max: 9999 })
  return {
    name: r.text('name', { required: true, max: 60 }) ?? '',
    display: display as AttributeDisplayDto,
    ...(sequence !== undefined ? { sequence } : {}),
    values,
  }
}

async function toAttributes(deps: ProductDeps, only?: string): Promise<AttributeDto[]> {
  const [rows, values] = await Promise.all([
    only ? deps.t.attributes.find({ id: only }) : deps.t.attributes.find({}),
    only ? deps.t.values.find({ attribute_id: only }) : deps.t.values.find({}),
  ])
  return rows
    .sort((a, b) => a.sequence - b.sequence || a.name.localeCompare(b.name, 'tr'))
    .map((a) => ({
      id: a.id,
      name: a.name,
      display: a.display,
      sequence: a.sequence,
      version: a.version,
      values: values
        .filter((v) => v.attribute_id === a.id)
        .sort((x, y) => x.sequence - y.sequence)
        .map((v) => ({ id: v.id, code: v.code, name: v.name, colorHex: v.color_hex, sequence: v.sequence })),
    }))
}

/** Değer listesini eşitler: id ya da kodla eşleşen güncellenir, yenisi eklenir, kullanılmayan çıkarılır. */
async function syncValues(
  deps: ProductDeps,
  ctx: Pick<HandlerContext, 'newId' | 'companyId'>,
  attributeId: string,
  input: AttributeInput
) {
  const existing = await deps.t.values.find({ attribute_id: attributeId })
  const used = new Set((await deps.t.templateAttributes.find({ attribute_id: attributeId })).map((l) => l.value_id))
  const kept = new Set<string>()
  for (const [i, v] of input.values.entries()) {
    const match = existing.find((e) => (v.id ? e.id === v.id : e.code === v.code))
    if (v.id && !match)
      throw new ValidationError(__('Geçersiz girdi'), [{ path: `values[${i}].id`, message: __('bu özelliğe ait değil') }])
    if (match) {
      kept.add(match.id)
      await deps.t.values.update(
        { id: match.id },
        { code: v.code, name: v.name, color_hex: v.colorHex ?? '', sequence: i }
      )
    } else {
      const row: AttributeValueRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        attribute_id: attributeId,
        code: v.code,
        name: v.name,
        color_hex: v.colorHex ?? '',
        sequence: i,
      }
      await deps.t.values.insert(row)
    }
  }
  for (const e of existing) {
    if (kept.has(e.id)) continue
    if (used.has(e.id))
      throw new ConflictError(__('"{name}" değeri bir üründe kullanılıyor; listeden çıkarılamaz.', { name: e.name }), {
        details: { valueId: e.id },
      })
    await deps.t.values.delete({ id: e.id })
  }
}

export function setupQueryHandlers(deps: ProductDeps) {
  const categories: QueryHandlerRegistration<Record<string, never>, CategoryDto[]> = {
    query: ListCategories,
    access: READ,
    handle: () => toCategories(deps),
  }
  const category: QueryHandlerRegistration<{ id: string }, CategoryDto> = {
    query: GetCategory,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle({ id }) {
      const found = (await toCategories(deps)).find((c) => c.id === id)
      if (!found) throw new NotFoundError(__('Kategori bulunamadı.'))
      return found
    },
  }
  const attributes: QueryHandlerRegistration<Record<string, never>, AttributeDto[]> = {
    query: ListAttributes,
    access: READ,
    handle: () => toAttributes(deps),
  }
  return [categories, category, attributes]
}

export function setupCommandHandlers(deps: ProductDeps) {
  const createCategory: CommandHandlerRegistration<CategoryInput, CategoryDto> = {
    command: CreateCategory,
    access: SETTINGS,
    validate(input) {
      const r = new InputReader(input)
      const value = readCategory(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await checkCategory(deps, input)
      const now = ctx.now().toISOString()
      const row: CategoryRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        code: input.code,
        name: input.name,
        parent_id: input.parentId ?? null,
        default_tax_group_id: input.defaultTaxGroupId ?? null,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.t.categories.insert(row)
      ctx.audit.resource('product.category', row.id)
      return (await toCategories(deps)).find((c) => c.id === row.id)!
    },
  }

  const updateCategory: CommandHandlerRegistration<CategoryInput & { id: string; version: number }, CategoryDto> = {
    command: UpdateCategory,
    access: SETTINGS,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readCategory(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await deps.t.categories.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Kategori bulunamadı.'))
      await checkCategory(deps, input, before.id)
      const patch = {
        code: input.code,
        name: input.name,
        parent_id: input.parentId ?? null,
        default_tax_group_id: input.defaultTaxGroupId ?? null,
        updated_at: ctx.now().toISOString(),
      }
      await deps.t.categories.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource('product.category', before.id)
      return (await toCategories(deps)).find((c) => c.id === before.id)!
    },
  }

  const createAttribute: CommandHandlerRegistration<AttributeInput, AttributeDto> = {
    command: CreateAttribute,
    access: SETTINGS,
    validate(input) {
      const r = new InputReader(input)
      const value = readAttribute(r, input)
      r.done()
      return value
    },
    async handle(input, ctx) {
      if (await deps.t.attributes.findOne({ name: input.name }))
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'name', message: __('bu adla bir özellik var') }])
      const now = ctx.now().toISOString()
      const row: AttributeRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        name: input.name,
        display: input.display ?? 'select',
        sequence: input.sequence ?? 0,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.t.attributes.insert(row)
      await syncValues(deps, ctx, row.id, input)
      ctx.audit.resource('product.attribute', row.id)
      return (await toAttributes(deps, row.id))[0]!
    },
  }

  const updateAttribute: CommandHandlerRegistration<AttributeInput & { id: string; version: number }, AttributeDto> = {
    command: UpdateAttribute,
    access: SETTINGS,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readAttribute(r, input)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await deps.t.attributes.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Özellik bulunamadı.'))
      const same = await deps.t.attributes.findOne({ name: input.name })
      if (same && same.id !== before.id)
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'name', message: __('bu adla bir özellik var') }])
      await deps.t.attributes.updateVersioned({ id: before.id }, input.version, {
        name: input.name,
        display: input.display ?? before.display,
        sequence: input.sequence ?? before.sequence,
        updated_at: ctx.now().toISOString(),
      })
      await syncValues(deps, ctx, before.id, input)
      ctx.audit.resource('product.attribute', before.id)
      return (await toAttributes(deps, before.id))[0]!
    },
  }

  return [createCategory, updateCategory, createAttribute, updateAttribute]
}
