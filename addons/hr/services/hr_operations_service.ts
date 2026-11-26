import HrAttendance from '../models/hr_attendance.ts'
import HrAsset from '../models/hr_asset.ts'
import HrChecklist from '../models/hr_checklist.ts'
import HrAppraisal from '../models/hr_appraisal.ts'
import HrEmployee from '../models/hr_employee.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'
import { roundMoney } from '../../../app/utils/money.ts'

export interface OrgNode {
  employee: HrEmployee
  children: OrgNode[]
}

const DEFAULT_ONBOARDING_TASKS = [
  'SGK İşe Giriş Bildirgesi & Özlük Dosyası Tamamlandı',
  'Kurumsal E-Posta & ERP Kullanıcı Hesabı Açıldı',
  'Bilgisayar, Giriş Kartı ve Ekipman Zimmeti Teslim Edildi',
  'Departman & İSG Oryantasyon Eğitimi Tamamlandı',
] as const

const DEFAULT_OFFBOARDING_TASKS = [
  'Zimmetli Ekipmanlar (Laptop, Kart, Telefon) İade Alındı',
  'E-Posta ve ERP Sistem Erişimleri Kapatıldı',
  'Kalan İzin & Kıdem/İhbar Bordro Hesaplaması Tamamlandı',
  'SGK İşten Ayrılış Bildirgesi & İbraname İmzalatıldı',
] as const

function parseTimeToMinutes(hhmm: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim())
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null
  return hours * 60 + minutes
}

class HrOperationsService {
  // ─── Attendance / Time Tracking ────────────────────────────────────────────

  async recordAttendance(input: {
    employeeId: number
    date: string
    checkIn: string
    checkOut?: string | null
    status?: 'present' | 'late' | 'remote' | 'half_day'
    notes?: string | null
    standardDailyHours?: number
  }): Promise<HrAttendance> {
    if (!input.employeeId || !input.date || !input.checkIn) {
      throw new Error('Personel, tarih ve giriş saati zorunludur.')
    }

    const dailyStd = input.standardDailyHours ?? 9
    let workedHours = 0
    let overtimeHours = 0

    if (input.checkOut) {
      const inMin = parseTimeToMinutes(input.checkIn)
      const outMin = parseTimeToMinutes(input.checkOut)
      if (inMin !== null && outMin !== null && outMin > inMin) {
        workedHours = roundMoney((outMin - inMin) / 60)
        overtimeHours = roundMoney(Math.max(0, workedHours - dailyStd))
      }
    }

    const attendance = await HrAttendance.create({
      employeeId: input.employeeId,
      date: input.date,
      checkIn: input.checkIn,
      checkOut: input.checkOut || null,
      workedHours,
      overtimeHours,
      status: input.status || 'present',
      notes: input.notes?.trim() || null,
    })

    return attendance
  }

  async checkOutAttendance(
    attendanceId: number,
    checkOut: string,
    standardDailyHours: number = 9
  ): Promise<HrAttendance> {
    const record = await HrAttendance.find(attendanceId)
    if (!record) {
      throw new Error('Puantaj kaydı bulunamadı.')
    }

    const inMin = parseTimeToMinutes(record.checkIn)
    const outMin = parseTimeToMinutes(checkOut)
    if (inMin === null || outMin === null || outMin <= inMin) {
      throw new Error('Çıkış saati giriş saatinden sonra olmalıdır (HH:MM).')
    }

    record.checkOut = checkOut
    record.workedHours = roundMoney((outMin - inMin) / 60)
    record.overtimeHours = roundMoney(Math.max(0, record.workedHours - standardDailyHours))
    await record.save()

    return record
  }

  // ─── Assets / Zimmet Management ────────────────────────────────────────────

  async assignAsset(input: {
    employeeId: number
    name: string
    category?: 'laptop' | 'phone' | 'vehicle' | 'access_card' | 'other'
    serialNumber?: string | null
    assignedDate?: string
    notes?: string | null
  }): Promise<HrAsset> {
    if (!input.employeeId || !input.name.trim()) {
      throw new Error('Personel ve zimmet ekipman adı zorunludur.')
    }

    const code = await generateSequence(HrAsset, {
      prefix: 'ZMT',
      year: new Date().getFullYear(),
      padding: 4,
      column: 'code',
    })

    const asset = await HrAsset.create({
      employeeId: input.employeeId,
      code,
      name: input.name.trim(),
      category: input.category || 'laptop',
      serialNumber: input.serialNumber?.trim() || null,
      assignedDate: input.assignedDate || new Date().toISOString().split('T')[0],
      status: 'assigned',
      notes: input.notes?.trim() || null,
    })

    await audit.log({
      module: 'hr',
      action: 'Zimmet Atandı',
      summary: `[${asset.code}] "${asset.name}" personele (#${asset.employeeId}) zimmetlendi.`,
      entityType: 'hr_asset',
      entityId: asset.id,
    })

    return asset
  }

  async returnAsset(assetId: number): Promise<HrAsset> {
    const asset = await HrAsset.find(assetId)
    if (!asset) {
      throw new Error('Zimmet kaydı bulunamadı.')
    }
    asset.status = 'returned'
    asset.returnedDate = new Date().toISOString().split('T')[0]
    await asset.save()

    await audit.log({
      module: 'hr',
      action: 'Zimmet İade Alındı',
      summary: `[${asset.code}] "${asset.name}" iade alındı.`,
      entityType: 'hr_asset',
      entityId: asset.id,
    })

    return asset
  }

  async getUnreturnedAssets(employeeId: number): Promise<HrAsset[]> {
    return HrAsset.query().where('employee_id', employeeId).where('status', 'assigned')
  }

  // ─── Onboarding & Offboarding Checklists ───────────────────────────────────

  async createDefaultChecklist(
    employeeId: number,
    type: 'onboarding' | 'offboarding'
  ): Promise<HrChecklist[]> {
    const existing = await HrChecklist.query()
      .where('employee_id', employeeId)
      .where('type', type)
      .first()

    if (existing) {
      return HrChecklist.query().where('employee_id', employeeId).where('type', type)
    }

    const templates = type === 'onboarding' ? DEFAULT_ONBOARDING_TASKS : DEFAULT_OFFBOARDING_TASKS
    const dueDate = new Date(Date.now() + 7 * 86_400_000).toISOString().split('T')[0]

    return HrChecklist.createMany(
      templates.map((title) => ({
        employeeId,
        type,
        title,
        isCompleted: false,
        dueDate,
      }))
    )
  }

  async toggleChecklistItem(checklistId: number): Promise<HrChecklist> {
    const item = await HrChecklist.find(checklistId)
    if (!item) {
      throw new Error('Kontrol listesi maddesi bulunamadı.')
    }
    item.isCompleted = !item.isCompleted
    item.completedAt = item.isCompleted ? new Date().toISOString().split('T')[0] : null
    await item.save()
    return item
  }

  // ─── Performance Appraisals ────────────────────────────────────────────────

  async createAppraisal(input: {
    employeeId: number
    reviewerId?: number | null
    period: string
    score: number
    goalsSummary?: string | null
    strengths?: string | null
    improvements?: string | null
    notes?: string | null
  }): Promise<HrAppraisal> {
    if (!input.employeeId || !input.period.trim()) {
      throw new Error('Personel ve değerlendirme dönemi zorunludur.')
    }

    const clampedScore = Math.min(5, Math.max(1, Number(input.score) || 3))

    const appraisal = await HrAppraisal.create({
      employeeId: input.employeeId,
      reviewerId: input.reviewerId || null,
      period: input.period.trim(),
      score: clampedScore,
      goalsSummary: input.goalsSummary?.trim() || null,
      strengths: input.strengths?.trim() || null,
      improvements: input.improvements?.trim() || null,
      status: 'draft',
      notes: input.notes?.trim() || null,
    })

    await audit.log({
      module: 'hr',
      action: 'Performans Değerlendirmesi Açıldı',
      summary: `Personel #${input.employeeId} için [${input.period}] dönemi değerlendirmesi (${clampedScore}/5) oluşturuldu.`,
      entityType: 'hr_appraisal',
      entityId: appraisal.id,
    })

    return appraisal
  }

  async completeAppraisal(appraisalId: number): Promise<HrAppraisal> {
    const appraisal = await HrAppraisal.find(appraisalId)
    if (!appraisal) {
      throw new Error('Değerlendirme kaydı bulunamadı.')
    }
    appraisal.status = 'completed'
    await appraisal.save()
    return appraisal
  }

  // ─── Organization Chart Tree ───────────────────────────────────────────────

  async buildOrgTree(): Promise<OrgNode[]> {
    const employees = await HrEmployee.query()
      .where('status', '!=', 'terminated')
      .preload('department')
      .orderBy('name', 'asc')

    const nodeMap = new Map<number, OrgNode>()
    for (const emp of employees) {
      nodeMap.set(emp.id, { employee: emp, children: [] })
    }

    const roots: OrgNode[] = []
    for (const emp of employees) {
      const node = nodeMap.get(emp.id)!
      if (emp.managerId && emp.managerId !== emp.id && nodeMap.has(emp.managerId)) {
        nodeMap.get(emp.managerId)!.children.push(node)
      } else {
        roots.push(node)
      }
    }

    return roots
  }
}

export const hrOperationsService = new HrOperationsService()
export default hrOperationsService
