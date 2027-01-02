/**
 * Şablon roller (base kabul kriteri 1). Her yeni şirkete sistem yöneticisinin yanında yüklenir;
 * şirket bunları düzenleyebilir. Yalnızca base izinlerini içerir; iş modüllerinin rolleri aşağıdaki
 * `businessRoles` ile, modüller kurulduktan sonra eklenir.
 */
import { translated } from '@atlas/kernel'
export interface RoleTemplate {
  readonly key: string
  readonly name: string
  readonly description: string
  readonly permissions: readonly string[]
}

const READ = [
  'base.company.read',
  'base.user.read',
  'base.role.read',
  'base.master-data.read',
  'base.currency.read',
  'base.tax.read',
] as const

export const ROLE_TEMPLATES: readonly RoleTemplate[] = translated([
  {
    key: 'company_admin',
    name: 'Şirket yöneticisi',
    description: 'Bu şirketin kullanıcıları, rolleri, ana verisi, onay kuralları ve ayarları.',
    permissions: [
      ...READ,
      'base.company.manage',
      'base.user.manage',
      'base.role.manage',
      'base.master-data.manage',
      'base.currency.manage',
      'base.tax.manage',
      'base.sequence.manage',
      'base.settings.manage',
      'base.custom-field.manage',
      'base.audit.read',
      'base.approval-rule.manage',
      'base.approval.read',
      'base.approval.read-all',
      'base.delegation.manage',
    ],
  },
  {
    key: 'approver',
    name: 'Onaylayıcı',
    description: 'Kendisine düşen onay taleplerini görür ve karar verir.',
    permissions: ['base.company.read', 'base.approval.read'],
  },
  {
    key: 'read_only',
    name: 'Salt okuma',
    description: 'Temel kayıtları görüntüler, değişiklik yapamaz.',
    permissions: [...READ, 'base.approval.read'],
  },
])

/**
 * İş rolleri (Modül Kitapçığı 03, "Rol şablonları"). Kurulu modüllerin izinlerinden üretilir ve Roller ekranındaki
 * "Hazır rolleri ekle" düğmesiyle açılır; şirket açılırken iş modülleri henüz kurulmamış olabilir. `*` tek bölümün
 * yerini tutar: `crm.*.read`. `read-all` verilmeyen rol yalnızca kendi kayıtlarını görür. Belge başka modüle iş verince
 * (sipariş → sevk emri, kredi kontrolü, fatura taslağı) o modülün izni de rolde yer alır.
 */
interface BusinessRole {
  readonly name: string
  readonly description: string
  /** Rol, bu modüllerden biri kuruluysa önerilir */
  readonly modules: readonly string[]
  readonly allow: readonly string[]
  readonly deny?: readonly string[]
}

const COMMON = ['base.company.read', 'base.master-data.read', 'base.currency.read', 'base.tax.read']
const PARTNER_EDIT = ['contacts.partner.read', 'contacts.partner.create', 'contacts.partner.update']
const CATALOG_READ = ['product.product.read', 'product.pricelist.read']
/** Nakliyeci ve müşteri faturasının hangi sefere, işe ait olduğunu gören rol */
const FREIGHT_READ = ['logistics.trip.read', 'logistics.order.read']
const STOCK_READ = ['stock.workspace.read', 'stock.move.read']
/** Belgesini onay kuralından geçiren rol; kural bu izinle denetlenir */
const APPROVAL = 'base.approval.read'
/** Kayda sorumlu kişi atayan rol */
const USERS = 'base.user.read'
/** Belgesinde satış temsilcisine bağlı cariler de geçen rol; `read-all` olmadan o cari seçilemez */
const PARTNER_ALL = ['contacts.partner.read', 'contacts.partner.read-all']
/** Makineyi kullanan herkes bakım ekibine arıza bildirebilir */
const REPORT_FAULT = ['maintenance.request.create', 'maintenance.request.read']
/** Yalnızca sistemin çağırdığı ya da modül yöneticisine kalan izinler */
const INTERNAL = ['*.settings.manage', 'edocument.provider.manage', '*.*.record', 'sales.order.record-fulfilment']

const BUSINESS_ROLES: readonly BusinessRole[] = translated([
  {
    name: 'Satış temsilcisi',
    description: 'Kendi aday, fırsat, teklif ve siparişleri; cari ve ürün okuma, stok uygunluğu, sevk durumu ve müşteri bakiyesi.',
    modules: ['sales', 'crm'],
    allow: [
      ...COMMON,
      USERS,
      ...PARTNER_EDIT,
      ...CATALOG_READ,
      ...STOCK_READ,
      'crm.*.read',
      'crm.lead.*',
      'crm.opportunity.*',
      'crm.activity.*',
      'sales.quotation.*',
      'sales.order.read',
      'sales.order.create',
      'sales.order.update',
      'sales.return.read',
      'stock.transfer.read',
      'finance.balance.read',
    ],
    deny: ['*.*.read-all', '*.*.delete', '*.*.export', '*.*.report'],
  },
  {
    name: 'Satış yöneticisi',
    description: 'Bütün satış ve CRM kayıtları, sipariş onayı, fiyat değiştirme, blokaj kaldırma ve raporlar; siparişin sevk emri, kredi kontrolü ve fatura taslağı.',
    modules: ['sales', 'crm'],
    allow: [
      ...COMMON,
      ...PARTNER_EDIT,
      ...CATALOG_READ,
      ...STOCK_READ,
      'contacts.partner.read-all',
      'contacts.partner.export',
      'product.pricelist.manage',
      'product.cost.read',
      'crm.*.*',
      'sales.*.*',
      APPROVAL,
      USERS,
      'stock.order.request',
      'stock.transfer.read',
      'finance.ledger.read',
      'finance.invoice.read',
      'finance.invoice.create',
    ],
  },
  {
    name: 'Satın alma uzmanı',
    description: 'Talep, teklif isteği, sipariş ve tedarikçi fiyatları; tedarikçi kartı güncelleme, mal kabul emri ve satıcı faturası taslağı.',
    modules: ['purchase'],
    allow: [...COMMON, ...PARTNER_EDIT, ...CATALOG_READ, ...STOCK_READ, 'contacts.partner.read-all', APPROVAL, 'stock.transfer.read', 'stock.order.request', 'finance.balance.read', 'finance.vendor-bill.read', 'finance.vendor-bill.create', 'logistics.trip.read', 'purchase.*.*'],
    deny: ['purchase.requisition.approve', 'purchase.*.delete', 'purchase.match.resolve', 'purchase.agreement.manage'],
  },
  {
    name: 'Depo sorumlusu',
    description: 'Stok hareketleri, sevk, mal kabul ve sayım; ürün okuma.',
    modules: ['stock'],
    allow: [...COMMON, ...PARTNER_ALL, 'product.product.read', 'stock.*.*', 'purchase.order.receive', ...REPORT_FAULT],
    deny: ['stock.valuation.*', 'stock.production.post', 'stock.quarantine.post'],
  },
  {
    name: 'Üretim planlamacı',
    description: 'Reçete, rota, iş merkezi ve iş emirleri, üretim maliyeti; ürün ve stok okuma, eksik malzeme için satın alma talebi.',
    modules: ['manufacturing'],
    allow: [...COMMON, 'product.product.read', ...STOCK_READ, 'stock.transfer.read', 'stock.order.request', 'stock.production.post', ...PARTNER_ALL, 'hr.holiday.read', APPROVAL, 'purchase.requisition.read', 'purchase.requisition.create', 'purchase.requisition.update', 'purchase.requisition.submit', ...REPORT_FAULT, 'manufacturing.*.*'],
  },
  {
    name: 'Üretim operatörü',
    description: 'İş emirlerini görür; operasyon başlatır, malzeme ve üretim bildirir, makine arızasını bakıma iletir.',
    modules: ['manufacturing'],
    allow: [
      'base.master-data.read',
      'base.company.read',
      'product.product.read',
      'stock.move.read',
      'stock.order.request',
      'stock.production.post',
      'manufacturing.workspace.read',
      'manufacturing.workcenter.read',
      'manufacturing.bom.read',
      'manufacturing.routing.read',
      'manufacturing.work-order.read',
      'manufacturing.shopfloor.operate',
      ...REPORT_FAULT,
    ],
  },
  {
    name: 'Bakım planlamacı',
    description: 'Ekipman, bakım planı, arıza bildirimleri ve bütün bakım iş emirleri; parça için ürün ve stok.',
    modules: ['maintenance'],
    allow: [...COMMON, USERS, 'product.product.read', ...STOCK_READ, 'stock.production.post', 'manufacturing.workcenter.read', 'assets.asset.read', 'maintenance.*.*'],
  },
  {
    name: 'Bakım teknisyeni',
    description: 'Kendi ve ekibinin bakım iş emirlerini yürütür; arıza bildirir, sayaç okur, parça kullanır.',
    modules: ['maintenance'],
    allow: [
      'base.master-data.read',
      'base.company.read',
      'product.product.read',
      'stock.move.read',
      'stock.production.post',
      'maintenance.*.read',
      'maintenance.request.create',
      'maintenance.request.update',
      'maintenance.meter-reading.create',
      'maintenance.work-order.start',
      'maintenance.work-order.wait',
      'maintenance.work-order.resume',
      'maintenance.work-order.complete',
      'maintenance.work-order.execute',
    ],
  },
  {
    name: 'Filo sorumlusu',
    description: 'Bütün araçlar, sürücüler, yakıt, yasal takip, servis, ceza ve filo raporları; satıcı faturası taslağı.',
    modules: ['fleet'],
    allow: [...COMMON, USERS, 'contacts.partner.read', 'product.product.read', 'hr.employee.read', 'hr.department.read', 'assets.asset.read', 'finance.vendor-bill.read', 'finance.vendor-bill.create', 'fleet.*.*'],
  },
  {
    name: 'Nakliye sorumlusu',
    description: 'Taşıma işleri, araç atama, nakliyeciler, belgeler ve fatura taslakları.',
    modules: ['logistics'],
    allow: [...COMMON, USERS, ...PARTNER_ALL, 'contacts.partner.create', 'product.product.read', 'fleet.vehicle.read', 'fleet.vehicle.read-all', 'fleet.driver.read', 'fleet.compliance.read', 'finance.invoice.read', 'finance.invoice.create', 'finance.vendor-bill.read', 'finance.vendor-bill.create', 'finance.payment-request.read', 'finance.payment-request.create', ...STOCK_READ, 'stock.transfer.read', 'stock.order.request', 'logistics.*.*'],
  },
  {
    name: 'Sürücü',
    description: 'Yalnızca kullandığı aracı görür; yakıt ve km girer.',
    modules: ['fleet'],
    allow: [
      'fleet.workspace.read',
      'fleet.vehicle.read',
      'fleet.vehicle-model.read',
      'fleet.service-type.read',
      'fleet.odometer-log.read',
      'fleet.odometer-log.create',
      'fleet.fuel-log.read',
      'fleet.fuel-log.create',
      'fleet.compliance.read',
      'fleet.service.read',
      'fleet.incident.read',
    ],
  },
  {
    name: 'Mağaza müdürü',
    description: 'Mağazalar, kasalar, kasiyer yetkileri, vardiyalar, fiş iptali ve perakende raporları.',
    modules: ['pos'],
    allow: [
      ...COMMON,
      'base.user.read',
      ...PARTNER_EDIT,
      ...CATALOG_READ,
      ...STOCK_READ,
      'stock.order.request',
      'finance.cash.read',
      'finance.bank.read',
      'finance.invoice.read',
      'edocument.document.read',
      'edocument.retail.issue',
      'pos.*.*',
    ],
  },
  {
    name: 'Kasiyer',
    description: 'Tanımlı olduğu mağazanın kasasında vardiya açar, satış ve iade yapar; kendi fişlerini görür.',
    modules: ['pos'],
    allow: [
      ...COMMON,
      'contacts.partner.read',
      ...CATALOG_READ,
      'stock.order.request',
      'edocument.retail.issue',
      'pos.workspace.read',
      'pos.terminal.sell',
      'pos.terminal.return',
      'pos.shift.open',
      'pos.shift.close',
      'pos.shift.read',
      'pos.receipt.read',
    ],
  },
  {
    name: 'Kalite sorumlusu',
    description: 'Kontrol planı, muayene, uygunsuzluk kararı, karantina, DÖF ve kalite raporları.',
    modules: ['quality'],
    allow: [...COMMON, USERS, ...PARTNER_ALL, ...CATALOG_READ, ...STOCK_READ, 'stock.transfer.read', 'stock.quarantine.post', 'manufacturing.workcenter.read', 'quality.*.*'],
  },
  {
    name: 'Kalite kontrolcü',
    description: 'Muayene yapar, ölçüm girer, kabul ya da ret verir; uygunsuzluk bildirir ve kendi DÖF aksiyonunu tamamlar.',
    modules: ['quality'],
    allow: [
      'base.master-data.read',
      'base.company.read',
      USERS,
      ...PARTNER_ALL,
      'product.product.read',
      'stock.move.read',
      'stock.transfer.read',
      'stock.quarantine.post',
      'quality.*.read',
      'quality.inspection.create',
      'quality.inspection.update',
      'quality.inspection.start',
      'quality.inspection.accept',
      'quality.inspection.reject',
      'quality.ncr.create',
      'quality.ncr.update',
      'quality.capa-action.complete',
    ],
  },
  {
    name: 'Finans uzmanı',
    description: 'Fatura, tahsilat, ödeme, kasa ve banka; e-Belge gönderimi.',
    modules: ['finance'],
    allow: [
      ...COMMON,
      ...CATALOG_READ,
      ...PARTNER_EDIT,
      'contacts.partner.read-all',
      'contacts.partner.risk',
      APPROVAL,
      ...FREIGHT_READ,
      'logistics.trip.advance',
      'finance.*.*',
      'edocument.*.*',
    ],
  },
  {
    name: 'Muhasebeci',
    description: 'Fiş, dönem, KDV mahsubu ve sabit kıymet (satışının fatura taslağı dahil); finans kayıtlarını okuma.',
    modules: ['accounting'],
    allow: [
      ...COMMON,
      ...CATALOG_READ,
      'contacts.partner.read',
      'contacts.partner.read-all',
      'accounting.*.*',
      'assets.*.*',
      ...FREIGHT_READ,
      APPROVAL,
      USERS,
      'finance.invoice.create',
      'finance.*.read',
      'finance.*.read-all',
      'edocument.*.read',
    ],
    // Net ücretler ödeme taleplerinde görünür; muhasebe toplamlarla çalışır.
    deny: ['finance.payment-request.read'],
  },
  {
    name: 'İK uzmanı',
    description: 'Personel, istihdam dönemi ve izin kayıtlarının tamamı.',
    modules: ['hr'],
    allow: [...COMMON, APPROVAL, USERS, 'hr.*.*', 'payroll.*.read'],
    deny: ['payroll.report.read'],
  },
  {
    name: 'Bordro uzmanı',
    description: 'Ücret, puantaj, bordro, çıkış hesabı, yasal listeler ve banka dosyası; bütün personeli ve IBAN bilgisini görür.',
    modules: ['payroll'],
    allow: [
      ...COMMON,
      'base.approval.read',
      'hr.employee.read',
      'hr.employee.read-all',
      'hr.employee.sensitive',
      'hr.employment.read',
      'hr.department.read',
      'hr.holiday.read',
      'hr.leave-type.read',
      'hr.leave-request.read',
      'hr.leave-request.read-all',
      'finance.payment-request.read',
      'finance.payment-request.create',
      'payroll.*.*',
    ],
  },
  {
    name: 'Proje yöneticisi',
    description: 'Yönettiği projeler, görevler, ekip, zaman onayı ve projenin fatura taslağı.',
    modules: ['project'],
    allow: [...COMMON, APPROVAL, USERS, ...PARTNER_ALL, 'product.product.read', 'finance.invoice.read', 'finance.invoice.create', 'project.*.*'],
    deny: ['project.*.read-all', 'project.task-status.create', 'project.task-status.update', 'project.task-status.delete'],
  },
  {
    name: 'Destek temsilcisi',
    description: 'Kendi ve ekibinin biletleri, projeye bağlı bilette süre kaydı; cari okuma.',
    modules: ['helpdesk'],
    allow: [...COMMON, USERS, ...PARTNER_ALL, 'project.timesheet.read', 'project.timesheet.create', 'project.timesheet.delete', 'helpdesk.*.read', 'helpdesk.ticket.*'],
    deny: ['helpdesk.ticket.read-all', 'helpdesk.ticket.delete', 'helpdesk.ticket.export', 'helpdesk.mailbox.read'],
  },
  {
    name: 'Çalışan (self servis)',
    description: 'Kendi izin talebi, ücret pusulası ve zaman kaydı.',
    modules: ['hr', 'project', 'payroll'],
    allow: [
      APPROVAL,
      'hr.workspace.read',
      'payroll.workspace.read',
      'payroll.my-slip.read',
      'hr.self-service.use',
      'hr.employee.read',
      'hr.leave-type.read',
      'hr.holiday.read',
      'hr.leave-request.read',
      'hr.leave-request.create',
      'hr.leave-request.update',
      'hr.leave-request.submit',
      'hr.leave-request.cancel',
      'project.workspace.read',
      'project.project.read',
      'project.task.read',
      'project.task-status.read',
      'project.timesheet.read',
      'project.timesheet.create',
      'project.timesheet.update',
      'project.timesheet.submit',
      'project.timesheet.withdraw',
    ],
  },
  {
    name: 'Denetçi (salt okuma)',
    description: 'Bütün modüllerin kayıt ve raporlarını okur, değişiklik yapamaz.',
    modules: ['sales', 'purchase', 'stock', 'finance', 'accounting', 'crm', 'assets', 'hr', 'project', 'helpdesk', 'manufacturing', 'maintenance', 'quality', 'payroll', 'fleet', 'logistics', 'pos'],
    allow: ['*.*.read', '*.*.read-all', '*.*.report'],
  },
])

const matches = (pattern: string, permission: string) => {
  const [a, b] = [pattern.split('.'), permission.split('.')]
  return a.length <= b.length && a.every((part, i) => part === '*' || part === b[i])
}

export interface RoleProposal {
  readonly name: string
  readonly description: string
  readonly permissions: readonly string[]
}

/** Kurulu modüllerin izinlerinden açılabilecek iş rolleri */
export function businessRoles(installed: readonly string[]): RoleProposal[] {
  return BUSINESS_ROLES.flatMap(({ name, description, modules, allow, deny = [] }) => {
    if (!installed.some((p) => modules.includes(p.split('.')[0]!))) return []
    const denied = [...deny, ...INTERNAL]
    const permissions = installed.filter((p) => allow.some((x) => matches(x, p)) && !denied.some((x) => matches(x, p)))
    return [{ name, description, permissions }]
  })
}
