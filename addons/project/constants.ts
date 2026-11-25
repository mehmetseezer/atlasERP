/**
 * 📁 Proje & Görev Yönetimi Zengin Domain Tanımları & SSOT
 */

// ── 1. Proje Durum Tanımları (Project Status) ───────────────────────────────────
export const PROJECT_STATUS_DEFINITIONS = {
  planned: {
    code: 'planned',
    label: 'Planlama',
    badgeColor: 'sky',
    icon: 'ti ti-calendar-event',
    isClosed: false,
  },
  in_progress: {
    code: 'in_progress',
    label: 'Devam Ediyor',
    badgeColor: 'indigo',
    icon: 'ti ti-player-play',
    isClosed: false,
  },
  on_hold: {
    code: 'on_hold',
    label: 'Beklemede',
    badgeColor: 'amber',
    icon: 'ti ti-player-pause',
    isClosed: false,
  },
  completed: {
    code: 'completed',
    label: 'Tamamlandı',
    badgeColor: 'emerald',
    icon: 'ti ti-circle-check',
    isClosed: true,
  },
  cancelled: {
    code: 'cancelled',
    label: 'İptal Edildi',
    badgeColor: 'rose',
    icon: 'ti ti-circle-x',
    isClosed: true,
  },
} as const

export type ProjectStatus = keyof typeof PROJECT_STATUS_DEFINITIONS
export const PROJECT_STATUS_KEYS = Object.keys(
  PROJECT_STATUS_DEFINITIONS
) as readonly ProjectStatus[]

export function isProjectStatus(val: unknown): val is ProjectStatus {
  return typeof val === 'string' && val in PROJECT_STATUS_DEFINITIONS
}

export function getProjectStatusMeta(status: unknown) {
  if (isProjectStatus(status)) {
    return PROJECT_STATUS_DEFINITIONS[status]
  }
  return PROJECT_STATUS_DEFINITIONS.planned
}

// ── 2. Görev Aşamaları (Task Stages / Kanban) ───────────────────────────────────
export const TASK_STAGE_DEFINITIONS = {
  todo: {
    code: 'todo',
    label: 'Yapılacak',
    badgeColor: 'slate',
    icon: 'ti ti-list-check',
    isDone: false,
  },
  in_progress: {
    code: 'in_progress',
    label: 'İşlemde / Devam Ediyor',
    badgeColor: 'indigo',
    icon: 'ti ti-progress',
    isDone: false,
  },
  review: {
    code: 'review',
    label: 'İnceleme & Test',
    badgeColor: 'amber',
    icon: 'ti ti-eye-check',
    isDone: false,
  },
  done: {
    code: 'done',
    label: 'Tamamlandı',
    badgeColor: 'emerald',
    icon: 'ti ti-check',
    isDone: true,
  },
} as const

export type TaskStage = keyof typeof TASK_STAGE_DEFINITIONS
export const TASK_STAGE_KEYS = Object.keys(TASK_STAGE_DEFINITIONS) as readonly TaskStage[]

export function isTaskStage(val: unknown): val is TaskStage {
  return typeof val === 'string' && val in TASK_STAGE_DEFINITIONS
}

export function getTaskStageMeta(stage: unknown) {
  if (isTaskStage(stage)) {
    return TASK_STAGE_DEFINITIONS[stage]
  }
  return TASK_STAGE_DEFINITIONS.todo
}

// ── 3. Öncelik Seviyeleri (Priorities) ──────────────────────────────────────────
export const PRIORITY_DEFINITIONS = {
  1: { level: 1, label: 'Düşük', badgeColor: 'slate', icon: 'ti ti-arrow-down' },
  2: { level: 2, label: 'Normal', badgeColor: 'sky', icon: 'ti ti-minus' },
  3: { level: 3, label: 'Yüksek', badgeColor: 'amber', icon: 'ti ti-arrow-up' },
  4: { level: 4, label: 'Acil / Kritik', badgeColor: 'rose', icon: 'ti ti-flame' },
} as const

export type PriorityLevel = keyof typeof PRIORITY_DEFINITIONS

export function isPriorityLevel(val: unknown): val is PriorityLevel {
  return typeof val === 'number' && val in PRIORITY_DEFINITIONS
}

export function getPriorityMeta(priority: unknown) {
  const p = Number(priority)
  if (isPriorityLevel(p)) {
    return PRIORITY_DEFINITIONS[p]
  }
  return PRIORITY_DEFINITIONS[2]
}

// ── 4. Varsayılan Proje Modül Konfigürasyonu (SSOT) ─────────────────────────────
export const DEFAULT_PROJECT_CONFIG = {
  projectCodePrefix: 'PRJ',
  defaultHourlyRate: 750,
  defaultPriority: 2,
  defaultStage: 'todo' as TaskStage,
  enableTimeTracking: true,
  autoCreateFromSales: true,
  enableDeadlineAlerts: true,
} as const
