/**
 * Enterprise Project Lifecycle State Machine (SAP EPPM / Dynamics 365 Governance)
 * Enforces controlled stage transitions; unapproved projects cannot enter active execution.
 */

export type ProjectLifecycleStage =
  | 'draft'
  | 'submitted'
  | 'approved'
  | 'planned'
  | 'active'
  | 'on_hold'
  | 'completed'
  | 'closed'
  | 'cancelled'
  | 'archived'

export const LIFECYCLE_STAGE_META: Record<
  ProjectLifecycleStage,
  { label: string; badgeColor: string; order: number }
> = {
  draft: { label: 'Taslak', badgeColor: 'neutral', order: 1 },
  submitted: { label: 'Onaya Gönderildi', badgeColor: 'amber', order: 2 },
  approved: { label: 'Onaylandı', badgeColor: 'blue', order: 3 },
  planned: { label: 'Planlandı', badgeColor: 'indigo', order: 4 },
  active: { label: 'Aktif Yürütmede', badgeColor: 'emerald', order: 5 },
  on_hold: { label: 'Beklemede', badgeColor: 'amber', order: 6 },
  completed: { label: 'Tamamlandı', badgeColor: 'emerald', order: 7 },
  closed: { label: 'Kapatıldı', badgeColor: 'neutral', order: 8 },
  cancelled: { label: 'İptal Edildi', badgeColor: 'rose', order: 9 },
  archived: { label: 'Arşivlendi', badgeColor: 'neutral', order: 10 },
}

const ALLOWED_TRANSITIONS: Record<ProjectLifecycleStage, ProjectLifecycleStage[]> = {
  draft: ['submitted', 'cancelled'],
  submitted: ['approved', 'draft', 'cancelled'],
  approved: ['planned', 'active', 'cancelled'],
  planned: ['active', 'on_hold', 'cancelled'],
  active: ['on_hold', 'completed', 'cancelled'],
  on_hold: ['active', 'cancelled'],
  completed: ['closed', 'active'],
  closed: ['archived'],
  cancelled: ['archived', 'draft'],
  archived: [],
}

export class ProjectLifecycleEngine {
  static canTransition(from: string, to: string): boolean {
    const allowed = ALLOWED_TRANSITIONS[from as ProjectLifecycleStage]
    if (!allowed) return false
    return allowed.includes(to as ProjectLifecycleStage)
  }

  static getAllowedNextStages(current: string): ProjectLifecycleStage[] {
    return ALLOWED_TRANSITIONS[current as ProjectLifecycleStage] || []
  }

  static validateTransition(from: string, to: string): { ok: boolean; error?: string } {
    if (from === to) return { ok: true }
    if (!this.canTransition(from, to)) {
      const fromLabel = LIFECYCLE_STAGE_META[from as ProjectLifecycleStage]?.label || from
      const toLabel = LIFECYCLE_STAGE_META[to as ProjectLifecycleStage]?.label || to
      return {
        ok: false,
        error: `"${fromLabel}" durumundaki bir proje doğrudan "${toLabel}" aşamasına geçirilemez.`,
      }
    }
    return { ok: true }
  }
}
