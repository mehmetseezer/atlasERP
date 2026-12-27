/** Kurulum · Ürün ayarları (Modül Kitapçığı product, "Ayarlar"). */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetProductSettings,
  ListProductUnits,
  ListProductUsers,
  ListTaxGroups,
  UpdateProductSettings,
} from '../../../contracts/index.ts'
import { formFailure, list, str, type FormFailure } from '../form-errors.ts'

type Values = Record<string, unknown>
const SETTINGS = 'product.settings.manage'

async function page(ctx: HttpRequestContext, values?: Values, extra: { failure?: FormFailure; saved?: string } = {}) {
  const canEdit = await ctx.can(SETTINGS)
  const [settings, groups, units, users] = await Promise.all([
    ctx.queries.ask(GetProductSettings, {}),
    ctx.queries.ask(ListTaxGroups, {}),
    ctx.queries.ask(ListProductUnits, {}),
    canEdit ? ctx.queries.ask(ListProductUsers, {}) : Promise.resolve([]),
  ])
  return respond.view(
    'product::settings',
    {
      ...extra,
      canEdit,
      values: values ?? { ...settings, defaultTaxGroupId: settings.defaultTaxGroupId ?? '' },
      version: settings.version,
      taxGroupOptions: groups.map((g) => ({ value: g.id, label: g.name, sublabel: g.code })),
      unitOptions: units.map((u) => ({ value: u.code, label: u.name, sublabel: `${u.code} · ${u.categoryName}` })),
      userOptions: users.map((u) => ({ value: u.id, label: u.name })),
      links: {
        action: ctx.url('settings.update'),
        sequences: '/base/sequences',
        taxGroups: ctx.url('tax-groups.index'),
      },
    },
    extra.failure ? 422 : 200
  )
}

export const show = (ctx: HttpRequestContext): Promise<HttpResponse> =>
  page(ctx, undefined, ctx.query.saved === '1' ? { saved: __('Ürün ayarları kaydedildi.') } : {})

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const b = ctx.body
  const values = {
    variantCodePattern: str(b.variantCodePattern),
    defaultTaxGroupId: str(b.defaultTaxGroupId),
    defaultUomCode: str(b.defaultUomCode),
    internalBarcodePrefix: str(b.internalBarcodePrefix),
    phaseOutPurchase: str(b.phaseOutPurchase) === 'allow' ? ('allow' as const) : ('block' as const),
    priceNotifyUserIds: list(b.priceNotifyUserIds),
    obsoleteNotifyUserIds: list(b.obsoleteNotifyUserIds),
  }
  try {
    const { defaultTaxGroupId, ...rest } = values
    await ctx.commands.dispatch(UpdateProductSettings, {
      ...rest,
      version: Number(b.version),
      ...(defaultTaxGroupId ? { defaultTaxGroupId } : {}),
    })
    return respond.redirect(`${ctx.url('settings.show')}?saved=1`)
  } catch (error) {
    return page(ctx, values, { failure: formFailure(error) })
  }
}
