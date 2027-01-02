/**
 * İşe alış (ADR-0083): personel kartı, kimlik bilgisi ve istihdam dönemi tek komutta açılır. Her parça kendi komutuyla,
 * aynı transaction'da yazılır; kurallar ve izinler orada denetlenir.
 */
import { ValidationError, __ } from '@atlas/kernel'
import { InputReader, type CommandBus, type CommandHandlerRegistration } from '@atlas/sdk'
import { CreateEmployee, CreateEmployment, HireEmployee, UpdateEmployeeIdentity, type EmploymentDto, type HireInput } from '../contracts/index.ts'

const PARTS = ['person', 'job'] as const

export function hireHandler(commands: () => CommandBus): CommandHandlerRegistration<HireInput, EmploymentDto> {
  return {
    command: HireEmployee,
    access: { permission: 'hr.employee.create' },
    validate(input) {
      const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
      for (const key of PARTS) if (!raw[key] || typeof raw[key] !== 'object') throw new ValidationError(__('Geçersiz girdi'), [{ path: key, message: __('zorunlu') }])
      const r = new InputReader({ nationalId: raw.nationalId, iban: raw.iban })
      const nationalId = r.text('nationalId', { max: 11 }) ?? ''
      const iban = r.text('iban', { max: 42 }) ?? ''
      r.done()
      return { person: raw.person as HireInput['person'], job: raw.job as HireInput['job'], nationalId, iban }
    },
    async handle(input) {
      const bus = commands()
      const employee = await bus.dispatch(CreateEmployee, input.person)
      if (input.nationalId || input.iban) await bus.dispatch(UpdateEmployeeIdentity, { employeeId: employee.id, version: 0, nationalId: input.nationalId ?? '', iban: input.iban ?? '' })
      return bus.dispatch(CreateEmployment, { ...input.job, employeeId: employee.id })
    },
  }
}
