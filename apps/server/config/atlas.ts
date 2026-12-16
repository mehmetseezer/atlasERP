import { defineConfig } from '@atlas/core-kernel'

/** Ortam yapılandırma şeması (PDF 3.3 adım 1). Başlangıçta bir kez doğrulanır. */
export const appConfigSchema = defineConfig({
  env: { type: 'enum', env: 'NODE_ENV', values: ['development', 'test', 'production'], default: 'development' },
  logLevel: {
    type: 'enum',
    env: 'LOG_LEVEL',
    values: ['trace', 'debug', 'info', 'warn', 'error', 'fatal'],
    default: 'info',
  },
  dbFile: { type: 'string', env: 'ATLAS_DB_FILE', default: 'var/atlas.db' },
  dbReaders: { type: 'number', env: 'ATLAS_DB_READERS', default: 2, min: 1, max: 32 },
  dbBusyTimeoutMs: { type: 'number', env: 'ATLAS_DB_BUSY_TIMEOUT_MS', default: 5000, min: 0 },
  /** Geliştirmede NORMAL, üretimde FULL önerilir (PDF 7.2; ADR'de kesinleşir). */
  dbSynchronous: { type: 'enum', env: 'ATLAS_DB_SYNCHRONOUS', values: ['NORMAL', 'FULL'], default: 'NORMAL' },
  addonsPath: { type: 'string', env: 'ATLAS_ADDONS_PATH', default: 'addons' },
  /** Virgülle ayrılmış zorunlu modüller (PDF 5.6). Base geldiğinde varsayılanı "base" olacak. */
  requiredModules: { type: 'string', env: 'ATLAS_REQUIRED_MODULES', optional: true },
  /** PDF 8.5: oturum boşta kalma ve mutlak zaman aşımı (dakika). */
  sessionIdleMinutes: { type: 'number', env: 'SESSION_IDLE_MINUTES', default: 30, min: 1 },
  sessionAbsoluteMinutes: { type: 'number', env: 'SESSION_ABSOLUTE_MINUTES', default: 720, min: 1 },
  /**
   * Yalnızca geliştirme: giriş ekranı (Aşama 6) gelene kadar /_dev/login tüm
   * kayıtlı izinlere sahip bir geliştirici oturumu açar. Üretimde açılırsa
   * uygulama başlamaz.
   */
  devLogin: { type: 'boolean', env: 'ATLAS_DEV_LOGIN', default: false },
  shutdownTimeoutMs: { type: 'number', env: 'ATLAS_SHUTDOWN_TIMEOUT_MS', default: 10000, min: 100 },
})
