import type { SecurityPermissionDecl } from '../../../app/core/security/security_synchronizer.ts'

export const productPermissions: SecurityPermissionDecl[] = [
  {
    code: 'product.template.read',
    name: 'Ürün Kartlarını Görüntüleme',
    addon: 'product',
    category: 'Ürün Yönetimi',
    description: 'Ürün şablonlarını, fiyatlarını ve varyantlarını görüntüleyebilir.',
  },
  {
    code: 'product.template.create',
    name: 'Yeni Ürün Kartı Açma',
    addon: 'product',
    category: 'Ürün Yönetimi',
    description: 'Yeni hammadde, ticari mal veya hizmet ürünü tanımlayabilir.',
  },
  {
    code: 'product.template.write',
    name: 'Ürün Kartı Düzenleme',
    addon: 'product',
    category: 'Ürün Yönetimi',
    description: 'Ürün fiyatı, maliyeti, birimi ve özelliklerini güncelleyebilir.',
  },
  {
    code: 'product.template.delete',
    name: 'Ürün Kartı Silme',
    addon: 'product',
    category: 'Ürün Yönetimi',
    description: 'Kullanılmayan ürün kartlarını sistemden silebilir.',
  },
  {
    code: 'product.category.manage',
    name: 'Ürün Kategorilerini Yönetme',
    addon: 'product',
    category: 'Ürün Yönetimi',
    description: 'Kategori hiyerarşisini ve varsayılan özelliklerini yönetebilir.',
  },
  {
    code: 'product.pricelist.manage',
    name: 'Fiyat Listelerini Yönetme',
    addon: 'product',
    category: 'Fiyatlandırma',
    description: 'Müşteri bazlı ve kademeli fiyat listesi kurallarını tanımlayabilir.',
  },
]

export default productPermissions
