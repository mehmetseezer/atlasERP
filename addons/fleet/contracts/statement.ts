/** Yakıt kartı ekstresinin içe aktarılması (Modül Kitapçığı fleet, iş kuralı 4). */
import { defineCommand } from '@atlas/sdk'

export interface StatementImportInput {
  readonly fileName: string
  /** Dosyanın hücreleri; ilk satır başlıktır */
  readonly table: ReadonlyArray<readonly string[]>
}
export interface StatementImportDto {
  /** Yakıt kaydı açılan satırlar */
  readonly posted: number
  /** Araçla eşleşmeyen ya da kurala takılan, bekleyen listedeki satırlar */
  readonly pending: number
  /** Daha önce aktarılmış satırlar */
  readonly skipped: number
  /** Doluysa hiçbir satır yazılmamıştır; `row` dosyadaki satırdır */
  readonly errors: ReadonlyArray<{ readonly row: number; readonly field: string; readonly message: string }>
}
/** İzin: fleet.card-line.import */
export const ImportFuelStatement = defineCommand<StatementImportInput, StatementImportDto>('fleet.import-fuel-statement.v1')
