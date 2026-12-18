/**
 * finance opsiyonel bağımlılığı (Modül Kitapçığı sales, iş kuralı 5). finance henüz yazılmadı:
 * kurulu olsa bile okunacak sözleşme (`GetPartnerExposure`) yok, bu yüzden bakiye bilinmiyor
 * sayılır ve kredi kontrolü yalnızca açık siparişlerle yapılır. finance yazılınca bu adaptör
 * onun sözleşmesini çağırır.
 */
import type { Finance } from '../../application/ports/catalog.ts'

export function financeBalances(): Finance {
  return { partnerBalance: async () => null }
}
