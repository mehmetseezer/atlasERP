import type { SecurityPermissionDecl } from '../../../app/core/security/security_synchronizer.ts'

export const productPermissions: SecurityPermissionDecl[] = [
  {
    code: 'product.template.read',
    name: 'Ürün Kartlarını Görüntüleme',
    addon: 'product',
    category: 'Ürün Yönetimi',
    description: 'Ürün kartlarını, şablonları, fiyat listelerini ve varyantları görüntüleyebilir.',
  },
  {
    code: 'product.template.create',
    name: 'Yeni Ürün Kartı Açma',
    addon: 'product',
    category: 'Ürün Yönetimi',
    description: 'Yeni hammadde, mamul, ticari mal veya hizmet kartı oluşturabilir.',
  },
  {
    code: 'product.template.write',
    name: 'Ürün Kartı Düzenleme',
    addon: 'product',
    category: 'Ürün Yönetimi',
    description:
      'Ürün ana verisini, şirket dağıtımını, niteliklerini ve özelliklerini güncelleyebilir.',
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
    name: 'Kategori & Taksonomi Yönetimi',
    addon: 'product',
    category: 'Ürün Yönetimi',
    description: 'Kategori hiyerarşisini ve şablonları yönetebilir.',
  },
  {
    code: 'product.pricelist.manage',
    name: 'Fiyat Listeleri Yönetimi',
    addon: 'product',
    category: 'Fiyatlandırma',
    description: 'Müşteri bazlı ve kademeli fiyat listesi kurallarını tanımlayabilir.',
  },
]

export default productPermissions
