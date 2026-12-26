/**
 * HTTP adaptörünün ortam değişkenleri (PDF 3.3 adım 1: şema ile doğrulanır;
 * eksik/hatalı değer başlangıcı durdurur). Atlas Core değişkenleri
 * config/atlas.ts şemasındadır.
 */
import { Env } from '@adonisjs/core/env'
import { explainMissingAppKey } from './env_file.ts'

export default await Env.create(new URL('../', import.meta.url), {
  NODE_ENV: Env.schema.enum(['development', 'production', 'test'] as const),
  PORT: Env.schema.number(),
  HOST: Env.schema.string({ format: 'host' }),
  LOG_LEVEL: Env.schema.string.optional(),

  /** Çerez imzalama/şifreleme anahtarı (gizli; loglanmaz). */
  APP_KEY: Env.schema.secret(),
  APP_URL: Env.schema.string({ format: 'url', tld: false }),

  /**
   * Önündeki reverse proxy'nin adresi: virgülle ayrılmış IP/CIDR ya da loopback, linklocal, uniquelocal.
   * Boşsa kullanıcı adresi bağlantının adresidir ve X-Forwarded-* okunmaz.
   */
  TRUST_PROXY: Env.schema.string.optional(),

  /** PDF 8.5: boşta ve mutlak oturum zaman aşımı (dakika). */
  SESSION_IDLE_MINUTES: Env.schema.number.optional(),
  SESSION_ABSOLUTE_MINUTES: Env.schema.number.optional(),

  /** PDF 8.10: virgülle ayrılmış izinli origin listesi; boşsa çapraz origin isteği yok. */
  CORS_ALLOWED_ORIGINS: Env.schema.string.optional(),

  /** PDF 8.10: dakika başına istek sınırı (IP bazlı). */
  RATE_LIMIT_PER_MINUTE: Env.schema.number.optional(),

}).catch((error: unknown) => {
  // Başlangıç hatası yalnızca değişkenin adını söyler; dosyanın neden okunamadığını da ekle.
  if (!process.env.APP_KEY && error instanceof Error && 'help' in error) error.help = `${String(error.help)}\n\n${explainMissingAppKey()}`
  throw error
})
