/** İnsan kaynakları · İşe alış: kişi, kimlik ve iş bilgisi tek ekranda (ADR-0083). */
import { __ } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { EmployeeGenderOptions, EmployeeMaritalStatusOptions, EmploymentContractTypeOptions, EmploymentWorkTypeOptions, HireEmployee, type HireInput } from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { departmentOptions, managerOptions, positionOptions } from './options.ts'

const PERSON = ['firstName', 'lastName', 'birthDate', 'gender', 'maritalStatus', 'email', 'phone', 'address', 'emergencyName', 'emergencyPhone'] as const
const JOB = ['startDate', 'departmentId', 'positionId', 'managerId', 'contractType', 'contractEnd', 'workType', 'probationEnd', 'sgkWorkplace', 'sgkNo'] as const
type Key = (typeof PERSON)[number] | (typeof JOB)[number] | 'nationalId' | 'iban' | 'childrenCount'
type Values = Partial<Record<Key, string>>

async function page(ctx: HttpRequestContext, values: Values, failure?: FormFailure): Promise<HttpResponse> {
  const [departments, positions, managers, canJob, canIdentity] = await Promise.all([departmentOptions(ctx), positionOptions(ctx), managerOptions(ctx), ctx.can('hr.employment.create'), ctx.can('hr.employee.sensitive')])
  return respond.view(
    'hr::hiring/form',
    {
      values,
      failure: failure ?? null,
      canJob,
      canIdentity,
      missing: [...(departments.length ? [] : [{ text: __('Önce departman açın'), href: ctx.url('departments.new') }]), ...(positions.length ? [] : [{ text: __('Önce pozisyon açın'), href: ctx.url('positions.new') }])],
      options: { gender: EmployeeGenderOptions, maritalStatus: EmployeeMaritalStatusOptions, contractType: EmploymentContractTypeOptions, workType: EmploymentWorkTypeOptions, departmentId: departments, positionId: positions, managerId: managers },
      links: { action: ctx.url('hiring.store'), index: ctx.url('employees.index') },
    },
    failure ? 422 : 200
  )
}

export const create = (ctx: HttpRequestContext) => page(ctx, { startDate: localDate(new Date()), contractType: 'indefinite', workType: 'full' })

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const pick = (keys: readonly Key[]) => Object.fromEntries(keys.map((k) => [k, str(ctx.body[k]).trim()] as const).filter(([, v]) => v))
  const values: Values = pick([...PERSON, ...JOB, 'nationalId', 'iban', 'childrenCount'])
  try {
    const job = await ctx.commands.dispatch(HireEmployee, {
      person: { ...pick(PERSON), ...(values.childrenCount ? { childrenCount: Number(values.childrenCount) } : {}) },
      job: pick(JOB),
      ...(values.nationalId ? { nationalId: values.nationalId } : {}),
      ...(values.iban ? { iban: values.iban } : {}),
    } as unknown as HireInput)
    return respond.redirect(`${ctx.url('employments.show', { id: job.id })}?saved=hired`)
  } catch (error) {
    return page(ctx, values, formFailure(error))
  }
}
