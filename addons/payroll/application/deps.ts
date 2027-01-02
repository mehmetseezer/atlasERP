/** Bordro kurallarının başka modüllerden beklediği işler; infrastructure/adapters/services.ts bağlar. */
import type { HandlerContext } from '@atlas/sdk'
import type { CalendarDay, Leave } from '../domain/calendar.ts'
import type { PayrollTables } from './tables.ts'

export type Ctx = Omit<HandlerContext, 'publish'>

export interface Employment {
  readonly startDate: string
  readonly endDate: string | null
}
/** Ayda çalışan personel ve o ay geçerli istihdamı */
export interface Person {
  readonly employeeId: string
  readonly number: string
  readonly name: string
  readonly department: string
  readonly costCenter: string
  readonly sgkWorkplace: string
  readonly sgkNo: string
  readonly email: string
  /** Sistem hesabı varsa kullanıcısı */
  readonly userId: string | null
  /** Aralığa değen istihdamlar, eskiden yeniye */
  readonly employments: readonly Employment[]
  /** Ayrılan personelin kullanılmayan izin günü */
  readonly unusedLeaveDays: string | null
}
export interface Letterhead {
  readonly name: string
  readonly address: string
  /** Logo yoksa boş */
  readonly logoUrl: string
  readonly facts: ReadonlyArray<{ readonly label: string; readonly value: string }>
}
/** Net ücretin ya da çıkış ödemesinin finanstaki ödeme talebi */
export interface PaymentOrder {
  /** Verilmezse bordro satırı */
  readonly sourceType?: string
  readonly sourceId: string
  readonly sourceNo: string
  readonly payee: string
  readonly amount: string
  readonly dueDate: string
  readonly description: string
}
export interface PayrollServices {
  people(from: string, to: string): Promise<Person[]>
  calendar(from: string, to: string): Promise<CalendarDay[]>
  leaves(employeeId: string, from: string, to: string): Promise<Leave[]>
  letterhead(): Promise<Letterhead>
  /** Maskeli IBAN; kayıtlı değilse boş */
  employeeName(employeeId: string): Promise<string>
  maskedIban(employeeId: string): Promise<string>
  /** Açık kimlik bilgisi görüntülemesini hr denetim kaydına yazar. */
  recordIbanView(employeeId: string): Promise<void>
  /** Açık IBAN; önceden `recordIbanView` ister */
  iban(employeeId: string): Promise<string>
  /** Ödenmemiş taleplerin kaynak kimlikleri; finance yoksa ya da kullanıcı göremiyorsa null */
  unpaidSources(): Promise<ReadonlySet<string> | null>
  /** Etkin sistem kullanıcıları; listeyi göremeyene boş */
  users(): Promise<Array<{ value: string; label: string }>>
  /** Oturumdaki kullanıcının personel kimliği */
  myEmployeeId(): Promise<string | undefined>
  /** finance kurulu değilse undefined */
  payments(): { request(order: PaymentOrder): Promise<void>; cancel(sourceId: string, sourceType?: string): Promise<boolean> } | undefined
}
export interface PayrollDeps {
  readonly t: PayrollTables
  readonly s: PayrollServices
}
