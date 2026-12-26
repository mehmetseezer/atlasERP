/**
 * Konsol ve worker süreçleri `.env` dosyasını HTTP süreciyle aynı yoldan okur: üçü aynı veritabanını ve aynı
 * şifreleme anahtarını kullanmalıdır. Ortamda zaten tanımlı değişken dosyadakinden önce gelir.
 */
import { EnvProcessor } from '@adonisjs/core/env'
import { explainMissingAppKey } from './env_file.ts'

export async function loadEnv(): Promise<void> {
  await new EnvProcessor(new URL('../', import.meta.url)).process()
  if (!process.env.APP_KEY && !process.env.ATLAS_FIELD_KEYS) console.error(explainMissingAppKey())
}
