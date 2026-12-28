/** Ürün görselleri (Modül Kitapçığı product, `product_images`): ilk sıradaki görsel kapaktır. */
import { NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  AddProductImage,
  ListProductImages,
  MoveProductImageFirst,
  ProductUpdatedV1,
  ReadProductImage,
  RemoveProductImage,
  type ProductImageDto,
} from '../contracts/index.ts'
import { READ, UPDATE, type ProductDeps } from './deps.ts'
import { loadTemplate } from './products.ts'
import type { ImageRow, TemplateRow } from './rows.ts'

export const MAX_IMAGES = 12
const IMAGE = /\.(png|jpe?g|webp|gif)$/i

const toImage = (r: ImageRow): ProductImageDto => ({ id: r.id, templateId: r.template_id, name: r.file_name })

const readId = (input: unknown) => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  r.done()
  return { id }
}

export function imageQueryHandlers(deps: ProductDeps) {
  const list: QueryHandlerRegistration<{ templateId: string }, ProductImageDto[]> = {
    query: ListProductImages,
    access: READ,
    async handle(input) {
      const rows = await deps.t.images.find({ template_id: String(input?.templateId ?? '') }, { orderBy: [['sequence', 'asc']] })
      return rows.map(toImage)
    },
  }
  const read: QueryHandlerRegistration<{ id: string; thumbnail?: boolean }, { name: string; mime: string; data: Uint8Array }> = {
    query: ReadProductImage,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const thumbnail = r.bool('thumbnail') ?? false
      r.done()
      return { id, thumbnail }
    },
    async handle(input, ctx) {
      const row = await deps.t.images.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Görsel bulunamadı.'))
      if (input.thumbnail) return { name: row.file_name, ...(await ctx.files.thumbnail(row.file_id)) }
      const { file, data } = await ctx.files.read(row.file_id)
      return { name: file.name, mime: file.mime, data }
    },
  }
  return [list, read]
}

export function imageCommandHandlers(deps: ProductDeps) {
  const changed = async (ctx: HandlerContext, t: TemplateRow, before: string | null, after: string | null) => {
    await deps.t.templates.update({ id: t.id }, { updated_at: ctx.now().toISOString(), version: t.version + 1 })
    ctx.audit.resource('product.template', t.id, { image: { before, after } })
    ctx.publish(ProductUpdatedV1, { templateId: t.id, variantId: null, changed: ['images'] }, { aggregateId: t.id })
  }
  const own = async (id: string) => {
    const found = await deps.t.images.findOne({ id })
    if (!found) throw new NotFoundError(__('Görsel bulunamadı.'))
    const t = await loadTemplate(deps, found.template_id, true)
    const rows = await deps.t.images.find({ template_id: t.id }, { orderBy: [['sequence', 'asc']] })
    return { t, rows, row: rows.find((r) => r.id === id)! }
  }

  const add: CommandHandlerRegistration<{ templateId: string; name: string; data: Uint8Array }, ProductImageDto> = {
    command: AddProductImage,
    access: UPDATE,
    validate(input) {
      const v = (input ?? {}) as { templateId?: unknown; name?: unknown; data?: unknown }
      const r = new InputReader({ templateId: v.templateId, name: v.name })
      const templateId = r.text('templateId', { required: true, pattern: ID }) ?? ''
      const name = r.text('name', { required: true, max: 255 }) ?? ''
      if (name && !IMAGE.test(name)) r.issues.push({ path: 'image', message: __('PNG, JPG, WEBP ya da GIF olmalı') })
      if (!(v.data instanceof Uint8Array) || v.data.byteLength === 0) r.issues.push({ path: 'image', message: __('zorunlu') })
      r.done()
      return { templateId, name, data: v.data as Uint8Array }
    },
    async handle(input, ctx) {
      const t = await loadTemplate(deps, input.templateId, true)
      const rows = await deps.t.images.find({ template_id: t.id })
      if (rows.length >= MAX_IMAGES)
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'image', message: __('bir üründe en çok {MAX_IMAGES} görsel olur', { MAX_IMAGES }) }])
      const file = await ctx.files.store({ name: input.name, data: input.data })
      const row: ImageRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        template_id: t.id,
        file_id: file.id,
        file_name: file.name,
        sequence: Math.max(0, ...rows.map((r) => r.sequence)) + 1,
        created_at: ctx.now().toISOString(),
      }
      await deps.t.images.insert(row)
      await changed(ctx, t, null, file.name)
      return toImage(row)
    },
  }

  const first: CommandHandlerRegistration<{ id: string }, void> = {
    command: MoveProductImageFirst,
    access: UPDATE,
    validate: readId,
    async handle(input, ctx) {
      const { t, rows, row } = await own(input.id)
      if (rows[0]!.id === row.id) return
      const order = [row, ...rows.filter((r) => r.id !== row.id)]
      for (const [i, r] of order.entries()) if (r.sequence !== i + 1) await deps.t.images.update({ id: r.id }, { sequence: i + 1 })
      await changed(ctx, t, rows[0]!.file_name, row.file_name)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: RemoveProductImage,
    access: UPDATE,
    validate: readId,
    async handle(input, ctx) {
      const { t, row } = await own(input.id)
      await deps.t.images.delete({ id: row.id })
      await ctx.files.hide(row.file_id)
      await changed(ctx, t, row.file_name, null)
    },
  }
  return [add, first, remove]
}
