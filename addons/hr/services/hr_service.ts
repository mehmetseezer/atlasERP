import db from '@adonisjs/lucid/services/db'

export class HrService {
  /**
   * 📊 İnsan Kaynakları Paneli İstatistikleri (Optimize SQL)
   */
  async calculateStats() {
    const [empStats, deptStats, leaveStats] = await Promise.all([
      db.rawQuery(
        `SELECT COUNT(*) as total, COUNT(CASE WHEN status = 'active' THEN 1 END) as active, COUNT(CASE WHEN status = 'on_leave' THEN 1 END) as on_leave FROM hr_employees`
      ),
      db.rawQuery(`SELECT COUNT(*) as total FROM hr_departments`),
      db.rawQuery(`SELECT COUNT(*) as total FROM hr_leaves WHERE status = 'draft'`),
    ])

    const empRow = Array.isArray(empStats) ? empStats[0] : empStats.rows?.[0]
    const deptRow = Array.isArray(deptStats) ? deptStats[0] : deptStats.rows?.[0]
    const leaveRow = Array.isArray(leaveStats) ? leaveStats[0] : leaveStats.rows?.[0]

    return {
      totalEmployees: Number(empRow?.total ?? 0),
      activeEmployees: Number(empRow?.active ?? 0),
      onLeaveEmployees: Number(empRow?.on_leave ?? 0),
      totalDepartments: Number(deptRow?.total ?? 0),
      pendingLeaves: Number(leaveRow?.total ?? 0),
    }
  }
}

const hrService = new HrService()
export default hrService
