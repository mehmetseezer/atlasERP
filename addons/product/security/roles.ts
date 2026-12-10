import type { SecurityRoleDecl } from '../../../app/core/security/security_synchronizer.ts'

export const productRoles: SecurityRoleDecl[] = [
  {
    code: 'product_user',
    name: 'Ürün Kullanıcısı',
    addon: 'product',
    description: 'Ürün kartlarını ve fiyat listelerini görüntüleyebilir.',
    permissions: ['product.template.read'],
  },
  {
    code: 'product_manager',
    name: 'Ürün Yöneticisi',
    addon: 'product',
    description:
      'Tüm ürün, varyant, şablon, kategori, şirket dağıtımı ve fiyat listesi tanımlarını yönetebilir.',
    permissions: [
      'product.template.read',
      'product.template.create',
      'product.template.write',
      'product.template.delete',
      'product.category.manage',
      'product.pricelist.manage',
    ],
  },
]

export default productRoles
