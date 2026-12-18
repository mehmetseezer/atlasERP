/**
 * Özel alan tanımları (ADR-0010; base · Sistem yönetimi → Kurulum → Özel alanlar). Değerleri
 * hedef kaydın sahibi modül kendi formunda okur ve yazar; burada yalnızca tanımlar yönetilir.
 */
import { defineCommand, defineQuery, type CustomFieldDefinition, type CustomFieldDefinitionInput } from '@atlas/sdk'

export interface CustomFieldTargetDto {
  readonly type: string
  readonly label: string
}

export interface CustomFieldDto extends CustomFieldDefinition {
  readonly targetLabel: string
  /** Değeri olan kayıt sayısı. */
  readonly usage: number
}

export const ListCustomFields = defineQuery<
  { readonly resourceType?: string },
  { targets: CustomFieldTargetDto[]; fields: CustomFieldDto[] }
>('base.list-custom-fields.v1')
export const GetCustomField = defineQuery<{ readonly id: string }, CustomFieldDto>('base.get-custom-field.v1')
export const SaveCustomField = defineCommand<CustomFieldDefinitionInput, CustomFieldDto>('base.save-custom-field.v1')
