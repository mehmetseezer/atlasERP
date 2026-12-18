import type { NavigationRegistry } from '@atlas/sdk'

/** Modül seçicide "Ürün bilgileri" (Modül Kitapçığı product, "Ekranlar ve menü"). */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({
    id: 'product',
    label: 'Ürün bilgileri',
    icon: 'ti ti-package',
    route: 'products.index',
    order: 110,
    children: [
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
        id: 'product.setup',
        label: 'Kurulum',
        icon: 'ti ti-settings',
        route: 'categories.index',
        children: [
          { id: 'product.categories', label: 'Kategoriler', icon: 'ti ti-category', route: 'categories.index' },
          { id: 'product.attributes', label: 'Özellikler', icon: 'ti ti-color-swatch', route: 'attributes.index' },
        ],
      },
    ],
  })
}
