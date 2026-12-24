/**
 * Ürün çalışma alanı (Modül Kitapçığı product, "Ekranlar"): taslak, eksik bilgili, fiyatsız ve
 * son eklenen ürünler.
 */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetProductWorkspace } from '../../../contracts/index.ts'
import { LIFECYCLE_BADGES, LIFECYCLE_LABELS, TYPE_LABELS, dmy } from './products.controller.ts'
// atlas:imports

interface Tile {
  title: string
  value: string
  icon: string
  href: string
  highlight?: boolean
  alert?: boolean
}

export async function workspace(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [data, canCreate, canImport, canExport, canPrice, canSettings] = await Promise.all([
    ctx.queries.ask(GetProductWorkspace, {}),
    ctx.can('product.product.create'),
    ctx.can('product.product.import'),
    ctx.can('product.product.export'),
    ctx.can('product.pricelist.read'),
    ctx.can('product.settings.manage'),
  ])
  const c = data.counts
  const tiles: Tile[] = [
    { title: 'Etkin ürün', value: String(c.active), icon: 'ti ti-package', href: ctx.url('products.index') },
    { title: 'Taslak', value: String(c.draft), icon: 'ti ti-pencil', href: '#draft', highlight: c.draft > 0 },
    {
      title: 'Eksik bilgili',
      value: String(c.missing),
      icon: 'ti ti-alert-triangle',
      href: '#missing',
      highlight: c.missing > 0,
    },
    {
      title: 'Fiyatı olmayan',
      value: String(c.unpriced),
      icon: 'ti ti-tag',
      href: '#unpriced',
      alert: c.unpriced > 0,
    },
    { title: 'Bu ay eklenen', value: String(c.newThisMonth), icon: 'ti ti-plus', href: '#recent' },
  ]
  const links: Array<{ label: string; href: string }> = []
  // atlas:tiles
  return respond.view('product::workspace', {
    data,
    tiles,
    sideLinks: [
      {
        title: 'Ürünler',
        links: [
          { label: 'Tüm ürünler', href: ctx.url('products.index') },
          { label: 'Varyantlar', href: ctx.url('variants.index') },
          { label: 'Hizmetler', href: ctx.url('products.services') },
          ...(canPrice ? [{ label: 'Fiyat listeleri', href: ctx.url('pricelists.index') }] : []),
        ],
      },
      {
        title: 'İşlemler ve kurulum',
        links: [
          ...(canImport ? [{ label: 'Ürünleri içe aktar', href: ctx.url('products.import') }] : []),
          ...(canExport ? [{ label: 'Ürünleri dışa aktar', href: ctx.url('products.export') }] : []),
          { label: 'Kategoriler', href: ctx.url('categories.index') },
          { label: 'Vergi grupları', href: ctx.url('tax-groups.index') },
          ...(canSettings ? [{ label: 'Ürün ayarları', href: ctx.url('settings.show') }] : []),
        ],
      },
      ...(links.length ? [{ title: 'Diğer kayıtlar', links }] : []),
    ],
    canCreate,
    canImport,
    typeLabels: TYPE_LABELS,
    lifecycleLabels: LIFECYCLE_LABELS,
    lifecycleBadges: LIFECYCLE_BADGES,
    date: dmy,
    links: {
      show: (id: string) => ctx.url('products.show', { id }),
      create: ctx.url('products.new'),
      import: ctx.url('products.import'),
    },
  })
}
