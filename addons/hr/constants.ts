/**
 * 👥 HR Modülü Zengin Domain Tanımları & Tek Doğruluk Kaynağı (SSOT)
 */

export const LEAVE_TYPE_DEFINITIONS = {
  annual: {
    code: 'annual',
    label: 'Yıllık İzin',
    badgeColor: 'emerald',
    icon: 'ti ti-calendar',
    description: 'Kanuni ücretli yıllık dinlenme izni',
  },
  sick: {
    code: 'sick',
    label: 'Hastalık / Rapor',
    badgeColor: 'rose',
    icon: 'ti ti-heart-rate-monitor',
    description: 'Hekim raporlu sağlık izni',
  },
  unpaid: {
    code: 'unpaid',
    label: 'Ücretsiz İzin',
    badgeColor: 'amber',
    icon: 'ti ti-clock-pause',
    description: 'Maaş kesintili mazeret izni',
  },
  other: {
    code: 'other',
    label: 'Mazeret / Diğer',
    badgeColor: 'slate',
    icon: 'ti ti-dots',
    description: 'Evlilik, vefat veya özel mazeret izni',
  },
} as const

export type LeaveType = keyof typeof LEAVE_TYPE_DEFINITIONS
export const LEAVE_TYPE_KEYS = Object.keys(LEAVE_TYPE_DEFINITIONS) as readonly LeaveType[]

export function isLeaveType(val: unknown): val is LeaveType {
  return typeof val === 'string' && val in LEAVE_TYPE_DEFINITIONS
}

export function getLeaveTypeMeta(type: unknown) {
  if (isLeaveType(type)) {
    return LEAVE_TYPE_DEFINITIONS[type]
  }
  return LEAVE_TYPE_DEFINITIONS.other
}

export const EMPLOYMENT_TYPE_DEFINITIONS = {
  full_time: {
    code: 'full_time',
    label: 'Tam Zamanlı',
    badgeColor: 'sky',
    icon: 'ti ti-briefcase',
  },
  part_time: {
    code: 'part_time',
    label: 'Yarı Zamanlı',
    badgeColor: 'amber',
    icon: 'ti ti-clock',
  },
  contract: {
    code: 'contract',
    label: 'Sözleşmeli',
    badgeColor: 'indigo',
    icon: 'ti ti-file-certificate',
  },
  intern: {
    code: 'intern',
    label: 'Stajyer',
    badgeColor: 'teal',
    icon: 'ti ti-school',
  },
} as const

export type EmploymentType = keyof typeof EMPLOYMENT_TYPE_DEFINITIONS
export const EMPLOYMENT_TYPE_KEYS = Object.keys(
  EMPLOYMENT_TYPE_DEFINITIONS
) as readonly EmploymentType[]

export function isEmploymentType(val: unknown): val is EmploymentType {
  return typeof val === 'string' && val in EMPLOYMENT_TYPE_DEFINITIONS
}

export function getEmploymentTypeMeta(type: unknown) {
  if (isEmploymentType(type)) {
    return EMPLOYMENT_TYPE_DEFINITIONS[type]
  }
  return EMPLOYMENT_TYPE_DEFINITIONS.full_time
}

export const EMPLOYEE_STATUS_DEFINITIONS = {
  active: {
    code: 'active',
    label: 'Aktif Çalışan',
    badgeColor: 'emerald',
    icon: 'ti ti-user-check',
  },
  on_leave: {
    code: 'on_leave',
    label: 'İzinde',
    badgeColor: 'amber',
    icon: 'ti ti-plane',
  },
  terminated: {
    code: 'terminated',
    label: 'Ayrıldı',
    badgeColor: 'rose',
    icon: 'ti ti-user-x',
  },
} as const

export type EmployeeStatus = keyof typeof EMPLOYEE_STATUS_DEFINITIONS
export const EMPLOYEE_STATUS_KEYS = Object.keys(
  EMPLOYEE_STATUS_DEFINITIONS
) as readonly EmployeeStatus[]

export function isEmployeeStatus(val: unknown): val is EmployeeStatus {
  return typeof val === 'string' && val in EMPLOYEE_STATUS_DEFINITIONS
}

export function getEmployeeStatusMeta(status: unknown) {
  if (isEmployeeStatus(status)) {
    return EMPLOYEE_STATUS_DEFINITIONS[status]
  }
  return EMPLOYEE_STATUS_DEFINITIONS.active
}

/**
 * 💳 Masraf Kategorileri SSOT
 */
export const EXPENSE_CATEGORY_DEFINITIONS = {
  travel: { code: 'travel', label: 'Ulaşım & Seyahat', icon: 'ti ti-car', badgeColor: 'sky' },
  meals: {
    code: 'meals',
    label: 'Yemek & Temsil',
    icon: 'ti ti-tools-kitchen-2',
    badgeColor: 'amber',
  },
  accommodation: {
    code: 'accommodation',
    label: 'Konaklama',
    icon: 'ti ti-bed',
    badgeColor: 'purple',
  },
  supplies: {
    code: 'supplies',
    label: 'Ofis / Sarf Malzeme',
    icon: 'ti ti-package',
    badgeColor: 'indigo',
  },
  other: { code: 'other', label: 'Diğer / Çeşitli', icon: 'ti ti-dots', badgeColor: 'slate' },
} as const

export type ExpenseCategory = keyof typeof EXPENSE_CATEGORY_DEFINITIONS

export function isExpenseCategory(val: unknown): val is ExpenseCategory {
  return typeof val === 'string' && val in EXPENSE_CATEGORY_DEFINITIONS
}

export function getExpenseCategoryMeta(cat: unknown) {
  if (isExpenseCategory(cat)) {
    return EXPENSE_CATEGORY_DEFINITIONS[cat]
  }
  return EXPENSE_CATEGORY_DEFINITIONS.other
}

/**
 * 🧾 Masraf Onay Durumları SSOT
 */
export const EXPENSE_STATUS_DEFINITIONS = {
  draft: { code: 'draft', label: 'Taslak', badgeColor: 'slate' },
  submitted: { code: 'submitted', label: 'Onay Bekliyor', badgeColor: 'amber' },
  approved: { code: 'approved', label: 'Onaylandı', badgeColor: 'emerald' },
  paid: { code: 'paid', label: 'Ödendi', badgeColor: 'teal' },
  rejected: { code: 'rejected', label: 'Reddedildi', badgeColor: 'rose' },
} as const

export type ExpenseStatus = keyof typeof EXPENSE_STATUS_DEFINITIONS

export function isExpenseStatus(val: unknown): val is ExpenseStatus {
  return typeof val === 'string' && val in EXPENSE_STATUS_DEFINITIONS
}

/**
 * 🎯 İşe Alım Aday Aşamaları SSOT (5 Kademeli Kanban)
 */
export const RECRUITMENT_STAGE_DEFINITIONS = {
  initial: { code: 'initial', name: 'Ön Değerlendirme', color: 'blue', sequence: 1 },
  interview: { code: 'interview', name: 'Mülakat Aşaması', color: 'amber', sequence: 2 },
  offer: { code: 'offer', name: 'Teklif Sunuldu', color: 'purple', sequence: 3 },
  hired: { code: 'hired', name: 'İşe Alındı 🎉', color: 'emerald', sequence: 4 },
  refused: { code: 'refused', name: 'Reddedildi', color: 'slate', sequence: 5 },
} as const

export type RecruitmentStage = keyof typeof RECRUITMENT_STAGE_DEFINITIONS

export function isRecruitmentStage(val: unknown): val is RecruitmentStage {
  return typeof val === 'string' && val in RECRUITMENT_STAGE_DEFINITIONS
}

/**
 * ⚙️ İK Modülü Konfigürasyon SSOT
 */
export interface HrConfig {
  defaultAnnualLeaveDays: number
  probationMonths: number
  weeklyWorkHours: number
  requireManagerApproval: boolean
  autoNotifyApplicant: boolean
}

export const DEFAULT_HR_CONFIG: HrConfig = {
  defaultAnnualLeaveDays: 14,
  probationMonths: 2,
  weeklyWorkHours: 45,
  requireManagerApproval: true,
  autoNotifyApplicant: true,
} as const

/**
 * 📊 SGK Yasal Bordro Oranları (2024 Türkiye Yürürlük Oranları)
 * Kaynak: Sosyal Güvenlik Kurumu (SGK) 4/a (SSK) Tablosu
 */
export const PAYROLL_RATES = {
  /** İşçi SGK Primi (Kısa Vadeli + Uzun Vadeli Sigorta) */
  SGK_WORKER: 0.14,
  /** İşsizlik Sigortası İşçi Payı */
  UNEMPLOYMENT_WORKER: 0.01,
  /** Gelir Vergisi Oranı (İlk dilim basit hesap için standart) */
  INCOME_TAX: 0.15,
  /** Damga Vergisi Oranı */
  STAMP_TAX: 0.00759,
  /** İşveren SGK Primi (Tüm primler dahil) */
  SGK_EMPLOYER: 0.205,
  /** İşsizlik Sigortası İşveren Payı */
  UNEMPLOYMENT_EMPLOYER: 0.02,
} as const
