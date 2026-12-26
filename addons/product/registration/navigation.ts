import type { NavigationRegistry } from '@atlas/sdk'

/** Modül seçicide "Ürün bilgileri" (Modül Kitapçığı product, "Ekranlar ve menü"). */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({
    id: 'product',
    label: 'Ürün bilgileri',
    icon: 'svg:product',
    route: 'workspace.index',
    order: 110,
    children: [
      { id: 'product.workspace', label: 'Çalışma alanı', icon: 'ti ti-layout-dashboard', route: 'workspace.index' },
      {
        id: 'product.products',
        label: 'Ürünler',
        icon: 'ti ti-package',
        route: 'products.index',
        children: [
          { id: 'product.templates', label: 'Ürünler', icon: 'ti ti-package', route: 'products.index' },
          { id: 'product.variants', label: 'Varyantlar', icon: 'ti ti-packages', route: 'variants.index' },
          { id: 'product.services', label: 'Hizmetler', icon: 'ti ti-tool', route: 'products.services' },
        ],
      },
      {
        id: 'product.prices',
        label: 'Fiyatlar',
        icon: 'ti ti-tag',
        route: 'pricelists.index',
        permission: 'product.pricelist.read',
        children: [
          {
            id: 'product.pricelists',
            label: 'Fiyat listeleri',
            icon: 'ti ti-tag',
            route: 'pricelists.index',
            permission: 'product.pricelist.read',
          },
          {
            id: 'product.price-update',
            label: 'Toplu fiyat güncelleme',
            icon: 'ti ti-chart-percent',
            route: 'price-update.show',
            permission: 'product.pricelist.manage',
          },
        ],
      },
      {
        id: 'product.operations',
        label: 'İşlemler',
        icon: 'ti ti-arrows-exchange',
        route: 'products.import',
        permission: 'product.product.import',
        children: [
          {
            id: 'product.import',
            label: 'Ürünleri içe aktar',
            icon: 'ti ti-upload',
            route: 'products.import',
            permission: 'product.product.import',
          },
        ],
      },
      {
        id: 'product.setup',
        label: 'Kurulum',
        icon: 'ti ti-settings',
        route: 'categories.index',
        children: [
          { id: 'product.categories', label: 'Kategoriler', icon: 'ti ti-category', route: 'categories.index' },
          { id: 'product.brands', label: 'Markalar', icon: 'ti ti-rosette-discount-check', route: 'brands.index' },
          { id: 'product.attributes', label: 'Özellikler', icon: 'ti ti-color-swatch', route: 'attributes.index' },
          { id: 'product.tax-groups', label: 'Vergi grupları', icon: 'ti ti-receipt-tax', route: 'tax-groups.index' },
          {
            id: 'product.settings',
            label: 'Ürün ayarları',
            icon: 'ti ti-adjustments',
            route: 'settings.show',
            permission: 'product.settings.manage',
          },
          // atlas:navigation
        ],
      },
    ],
  })
}
