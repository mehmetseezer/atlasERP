/**
 * Özel alan tanımları (ADR-0010). Tanımlar Core'dadır; base yönetim portuyla listeler ve kaydeder.
 * Doğrulamanın asıl kuralları Core servisindedir; burada yalnızca girdi biçimi denetlenir.
 */
import { ValidationError, __ } from '@atlas/kernel'
import {
  CUSTOM_FIELD_TYPES,
  type AdministrationAccess,
  type CommandHandlerRegistration,
  type CustomFieldDefinition,
  type CustomFieldDefinitionInput,
  type CustomFieldOption,
  type CustomFieldType,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import {
  GetCustomField,
  ListCustomFields,
  SaveCustomField,
  type CustomFieldDto,
  type CustomFieldTargetDto,
} from '../contracts/index.ts'

export interface CustomFieldDeps {
  readonly admin: () => AdministrationAccess
}

const MANAGE = { permission: 'base.custom-field.manage' } as const

const optionalInt = (v: unknown, path: string): number | null => {
  if (v === undefined || v === null || v === '') return null
  if (typeof v === 'number' && Number.isSafeInteger(v)) return v
  throw new ValidationError(__('Özel alan tanımı geçersiz.'), [{ path, message: __('tam sayı olmalı') }])
}

const optionalText = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)

/** Komut girdisini biçim olarak denetler (tür, sayı, seçenek listesi). */
export function readCustomFieldInput(input: unknown): CustomFieldDefinitionInput {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ValidationError(__('Özel alan tanımı eksik.'))
  const i = input as Record<string, unknown>
  const type = String(i.type ?? '') as CustomFieldType
  if (!CUSTOM_FIELD_TYPES.includes(type)) {
    throw new ValidationError(__('Özel alan tanımı geçersiz.'), [{ path: 'type', message: __('geçerli bir alan türü seçin') }])
  }
  const options: CustomFieldOption[] = Array.isArray(i.options)
    ? (i.options as unknown[]).map((o) => {
        const r = (o && typeof o === 'object' ? o : {}) as Record<string, unknown>
        return { value: String(r.value ?? ''), label: String(r.label ?? '') }
      })
    : []
  const version = optionalInt(i.version, 'version')
  return {
    ...(typeof i.id === 'string' && i.id ? { id: i.id } : {}),
    ...(version !== null ? { version } : {}),
    resourceType: String(i.resourceType ?? ''),
    code: String(i.code ?? ''),
    label: String(i.label ?? ''),
    type,
    required: i.required === true,
    filterable: i.filterable === true,
    options,
    min: optionalInt(i.min, 'min'),
    max: optionalInt(i.max, 'max'),
    maxLength: optionalInt(i.maxLength, 'maxLength'),
    scale: optionalInt(i.scale, 'scale'),
    linkType: optionalText(i.linkType),
    help: optionalText(i.help),
    sequence: optionalInt(i.sequence, 'sequence') ?? 0,
    active: i.active !== false,
  }
}

export function customFieldQueryHandlers(deps: CustomFieldDeps) {
  const toDto = async (
    companyId: string,
    def: CustomFieldDefinition,
    targets: readonly CustomFieldTargetDto[]
  ): Promise<CustomFieldDto> => ({
    ...def,
    targetLabel: targets.find((t) => t.type === def.resourceType)?.label ?? def.resourceType,
    usage: await deps.admin().customFields.usage(companyId, def.id),
  })

  const list: QueryHandlerRegistration<
    { resourceType?: string },
    { targets: CustomFieldTargetDto[]; fields: CustomFieldDto[] }
  > = {
    query: ListCustomFields,
    access: MANAGE,
    validate(input) {
      const resourceType =
        input && typeof input === 'object' ? (input as { resourceType?: unknown }).resourceType : undefined
      return typeof resourceType === 'string' && resourceType ? { resourceType } : {}
    },
    async handle(input, ctx) {
      const admin = deps.admin()
      const targets = admin.customFields.targets()
      const defs = await admin.customFields.list(ctx.companyId!, input.resourceType)
      const fields: CustomFieldDto[] = []
      for (const def of defs) fields.push(await toDto(ctx.companyId!, def, targets))
      return { targets, fields }
    },
  }

  const get: QueryHandlerRegistration<{ id: string }, CustomFieldDto> = {
    query: GetCustomField,
    access: MANAGE,
    validate(input) {
      const id = input && typeof input === 'object' ? (input as { id?: unknown }).id : undefined
      if (typeof id !== 'string' || !id)
        throw new ValidationError(__('Özel alan kimliği eksik.'), [{ path: 'id', message: __('zorunlu') }])
      return { id }
    },
    async handle(input, ctx) {
      const admin = deps.admin()
      return toDto(ctx.companyId!, await admin.customFields.get(ctx.companyId!, input.id), admin.customFields.targets())
    },
  }

  return [list, get]
}

export function customFieldCommandHandlers(deps: CustomFieldDeps) {
  const save: CommandHandlerRegistration<CustomFieldDefinitionInput, CustomFieldDto> = {
    command: SaveCustomField,
    access: MANAGE,
    validate: readCustomFieldInput,
    async handle(input, ctx) {
      const admin = deps.admin()
      const before = input.id ? await admin.customFields.get(ctx.companyId!, input.id) : undefined
      const def = await admin.customFields.save(ctx.companyId!, input)
      const changes: Record<string, { before: unknown; after: unknown }> = {}
      for (const key of ['label', 'type', 'required', 'filterable', 'active'] as const) {
        if (before?.[key] !== def[key]) changes[key] = { before: before?.[key] ?? null, after: def[key] }
      }
      ctx.audit.resource('custom-field', def.id, {
        code: { before: before?.code ?? null, after: def.code },
        ...changes,
      })
      const targets = admin.customFields.targets()
      return {
        ...def,
        targetLabel: targets.find((t) => t.type === def.resourceType)?.label ?? def.resourceType,
        usage: await admin.customFields.usage(ctx.companyId!, def.id),
      }
    },
  }
  return [save]
}
