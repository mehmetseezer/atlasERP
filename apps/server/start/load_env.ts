/**
 * Konsol ve worker süreçleri `.env` dosyasını HTTP süreciyle aynı yoldan okur: üçü aynı veritabanını ve aynı
 * şifreleme anahtarını kullanmalıdır. Ortamda zaten tanımlı değişken dosyadakinden önce gelir.
 */
import { EnvProcessor } from '@adonisjs/core/env'

export async function loadEnv(): Promise<void> {
  await new EnvProcessor(new URL('../', import.meta.url)).process()
}
