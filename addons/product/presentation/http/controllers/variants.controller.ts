/** Varyant listesi ve varyant kartı (kod, ağırlık, etkinlik, barkodlar). */
import { __ } from '@atlas/kernel'
import { gridPage, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetProductTemplate, ListVariants, UpdateVariant, type VariantDto } from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'
import { BARCODE_LABELS, TYPE_LABELS, trDecimal } from './products.controller.ts'

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const includeInactive = ctx.query.inactive === '1'
  const variants = await ctx.queries.ask(ListVariants, includeInactive ? { includeInactive } : {})
  return respond.view('product::variants/index', {
    ...gridPage(
      ctx.query,
      variants.map((v) => ({ ...v, weightText: v.weight ? __('{weight} kg', { weight: trDecimal(v.weight) }) : '' })),
      [
        { value: 'code', label: __('Varyant kodu') },
        { value: 'name', label: __('Ad') },
        { value: 'barcodePrimary', label: __('Barkod') },
      ]
    ),
    includeInactive,
    typeLabels: TYPE_LABELS,
    links: {
      show: (id: string) => ctx.url('variants.show', { id }),
      product: (id: string) => ctx.url('products.show', { id }),
      toggleInactive: includeInactive ? ctx.url('variants.index') : `${ctx.url('variants.index')}?inactive=1`,
    },
  })
}

async function findVariant(ctx: HttpRequestContext): Promise<VariantDto | undefined> {
  const all = await ctx.queries.ask(ListVariants, { includeInactive: true })
  return all.find((v) => v.id === ctx.params.id)
}

async function form(
  ctx: HttpRequestContext,
  variant: VariantDto,
  values: Record<string, unknown>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [product, canEdit] = await Promise.all([
    ctx.queries.ask(GetProductTemplate, { id: variant.templateId }),
    ctx.can('product.product.update'),
  ])
  return respond.view(
    'product::variants/form',
    {
      variant,
      product,
      values,
      ...extra,
      canEdit,
      barcodeLabels: BARCODE_LABELS,
      barcodes: product.barcodes.filter((b) => b.variantId === variant.id),
      links: {
        index: ctx.url('variants.index'),
        product: ctx.url('products.show', { id: product.id }),
        action: ctx.url('variants.update', { id: variant.id }),
      },
    },
    status
  )
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const variant = await findVariant(ctx)
  if (!variant) return respond.redirect(ctx.url('variants.index'))
  return form(
    ctx,
    variant,
    { code: variant.code, weight: trDecimal(variant.weight), isActive: variant.isActive },
    ctx.query.saved === '1' ? { saved: __('Varyant kaydedildi.') } : {}
  )
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = { code: str(ctx.body.code), weight: str(ctx.body.weight), isActive: flag(ctx.body.isActive) }
  try {
    await ctx.commands.dispatch(UpdateVariant, {
      id: ctx.params.id!,
      version: Number(ctx.body.version),
      ...(values.code ? { code: values.code } : {}),
      ...(values.weight ? { weight: values.weight } : {}),
      isActive: values.isActive,
    })
    return respond.redirect(`${ctx.url('variants.show', { id: ctx.params.id! })}?saved=1`)
  } catch (error) {
    const variant = await findVariant(ctx)
    if (!variant) return respond.redirect(ctx.url('variants.index'))
    return form(ctx, variant, values, { failure: formFailure(error) }, 422)
  }
}
