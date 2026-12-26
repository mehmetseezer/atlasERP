/**
 * Ürün çalışma alanı (Modül Kitapçığı product, "Ekranlar"): taslak, eksik bilgili, fiyatsız ve
 * son eklenen ürünler.
 */
import { respond, workspaceList, type HttpRequestContext, type HttpResponse, type WorkspaceTile } from '@atlas/sdk'
import { GetProductWorkspace } from '../../../contracts/index.ts'
import { LIFECYCLE_BADGES, LIFECYCLE_LABELS, TYPE_LABELS, dmy } from './products.controller.ts'
// atlas:imports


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
  const tiles: WorkspaceTile[] = [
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
  const all = ctx.url('products.index')
  const show = (id: string) => ctx.url('products.show', { id })
  const state = (x: keyof typeof LIFECYCLE_LABELS) => ({ text: LIFECYCLE_LABELS[x]!, badge: LIFECYCLE_BADGES[x]! })
  return respond.view('product::workspace', {
    workspace: {
      title: 'Ürün bilgileri',
      groups: [
        {
          caption: 'Kayıt',
          items: [
            ...(canCreate ? [{ text: 'Yeni ürün', icon: 'ti ti-plus', variant: 'primary', href: ctx.url('products.new') }] : []),
            ...(canImport ? [{ text: 'İçe aktar', icon: 'ti ti-upload', href: ctx.url('products.import') }] : []),
          ],
        },
      ],
      tiles,
      lists: [
        workspaceList(
          'unpriced',
          'Fiyatı olmayanlar',
          ['Kod', 'Ad', 'Tür', 'Durum'],
          data.unpriced,
          (p) => ({ href: show(p.id), cells: [p.code, p.name, TYPE_LABELS[p.type]!, state(p.lifecycle)] }),
          { count: c.unpriced, more: all, empty: 'Satılabilir ve etkin olup fiyat listesinde yer almayan ürün yok.' }
        ),
        workspaceList('missing', 'Eksik bilgili ürünler', ['Kod', 'Ad', 'Eksik'], data.missing, (p) => ({ href: show(p.id), cells: [p.code, p.name, p.missing.join(', ')] }), {
          count: c.missing,
          more: all,
          empty: 'Vergi grubu, kategori ya da barkodu eksik ürün yok.',
        }),
        workspaceList('draft', 'Taslak ürünler', ['Kod', 'Ad', 'Açılış'], data.draft, (p) => ({ href: show(p.id), cells: [p.code, p.name, dmy(p.createdAt)] }), {
          count: c.draft,
          more: all,
          empty: 'Taslak ürün yok. Yeni açılan ürünler etkinleştirilene kadar satış ve satın almada seçilemez.',
        }),
        workspaceList('recent', 'Son eklenenler', ['Kod', 'Ad', 'Durum', 'Açılış'], data.recent, (p) => ({ href: show(p.id), cells: [p.code, p.name, state(p.lifecycle), dmy(p.createdAt)] }), {
          more: all,
          empty: 'Henüz ürün yok.',
        }),
      ],
      links: [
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
    },
  })
}
