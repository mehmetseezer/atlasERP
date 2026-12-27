/** Kontrol listesi satırı sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'

/** Yanıt türü seçenekleri */
export const ChecklistLineKindOptions = translated([
  { value: 'yes_no', label: 'Uygun / uygun değil' },
  { value: 'measure', label: 'Ölçüm' },
  { value: 'note', label: 'Not' },
] as const)
export type ChecklistLineKind = (typeof ChecklistLineKindOptions)[number]['value']

export interface ChecklistLineDto {
  readonly id: string
  readonly sequence: number
  readonly question: string
  readonly kind: ChecklistLineKind
  readonly mandatory: boolean
  readonly unit: string
  readonly minValue: string | null
  readonly maxValue: string | null
}

export interface ChecklistLineInput {
  /** Kayıtlı satır; yeni satırda verilmez */
  readonly id?: string
  readonly question: string
  readonly kind: ChecklistLineKind
  readonly mandatory?: boolean
  readonly unit?: string
  readonly minValue?: string
  readonly maxValue?: string
}
