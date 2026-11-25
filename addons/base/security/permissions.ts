import type { SecurityPermissionDecl } from '../../../app/core/security/security_synchronizer.ts'

export const basePermissions: SecurityPermissionDecl[] = [
  {
    code: 'base.partner.read',
    name: 'Cari Kartları Görüntüleme',
    addon: 'base',
    category: 'Temel Veri',
    description: 'Müşteri, tedarikçi ve kontak cari kartlarını görüntüleyebilir.',
  },
  {
    code: 'base.partner.create',
    name: 'Yeni Cari Kart Açma',
    addon: 'base',
    category: 'Temel Veri',
    description: 'Yeni müşteri veya tedarikçi kartı oluşturabilir.',
  },
  {
    code: 'base.partner.write',
    name: 'Cari Kart Düzenleme',
    addon: 'base',
    category: 'Temel Veri',
    description: 'Cari kart bilgilerini, adreslerini ve limitlerini güncelleyebilir.',
  },
  {
    code: 'base.partner.delete',
    name: 'Cari Kart Silme',
    addon: 'base',
    category: 'Temel Veri',
    description: 'Kullanılmayan cari kartları silebilir.',
  },
  {
    code: 'base.sequence.read',
    name: 'Numara Şablonlarını Görüntüleme',
    addon: 'base',
    category: 'Sistem',
    description: 'Belge numara dizilerini (sequence) görüntüleyebilir.',
  },
  {
    code: 'base.sequence.write',
    name: 'Numara Şablonlarını Düzenleme',
    addon: 'base',
    category: 'Sistem',
    description: 'Belge numara dizilerini ve sayaçlarını güncelleyebilir.',
  },
  {
    code: 'base.system.manage',
    name: 'Sistem Ayarları ve Modül Yönetimi',
    addon: 'base',
    category: 'Sistem',
    description: 'Modülleri aktif/pasif yapabilir ve sistem ayarlarını değiştirebilir.',
  },
]

export default basePermissions
