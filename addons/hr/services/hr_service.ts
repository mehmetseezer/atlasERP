import HrEmployee from '../models/hr_employee.ts'
import HrDepartment from '../models/hr_department.ts'
import HrLeave from '../models/hr_leave.ts'

export class HrService {
  async calculateStats() {
    const [employees, departments, leaves] = await Promise.all([
      HrEmployee.all(),
      HrDepartment.all(),
      HrLeave.all(),
    ])

    const totalEmployees = employees.length
    const activeEmployees = employees.filter((e) => e.status === 'active').length
    const onLeaveEmployees = employees.filter((e) => e.status === 'on_leave').length
    const totalDepartments = departments.length
    const pendingLeaves = leaves.filter((l) => l.status === 'draft').length

    return {
      totalEmployees,
      activeEmployees,
      onLeaveEmployees,
      totalDepartments,
      pendingLeaves,
    }
  }
}

const hrService = new HrService()
export default hrService
