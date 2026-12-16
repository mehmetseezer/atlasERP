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
  /** PDF 8: yedekler ayrı ve izinli dizinde (upgrade öncesi otomatik yedek buraya yazılır). */
  backupDir: { type: 'string', env: 'ATLAS_BACKUP_DIR', default: 'var/backups' },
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
  /**
   * PDF 3.2/6.5: Faz A'da HTTP ve worker aynı süreçte çalışabilir. Açıksa
   * http profili outbox dispatcher'ı da başlatır; ayrı worker süreci
   * kullanılıyorsa kapatın (tek dispatcher önerilir).
   */
  embeddedWorker: { type: 'boolean', env: 'ATLAS_EMBEDDED_WORKER', default: true },
  /** PDF 6.5: polling aralığı ≈250–1000 ms. */
  outboxPollMs: { type: 'number', env: 'ATLAS_OUTBOX_POLL_MS', default: 500, min: 50, max: 60000 },
  outboxBatchSize: { type: 'number', env: 'ATLAS_OUTBOX_BATCH_SIZE', default: 20, min: 1, max: 500 },
  outboxLeaseMs: { type: 'number', env: 'ATLAS_OUTBOX_LEASE_MS', default: 30000, min: 1000 },
  /** PDF 6.4: azami deneme; aşılırsa dead-letter. */
  outboxMaxAttempts: { type: 'number', env: 'ATLAS_OUTBOX_MAX_ATTEMPTS', default: 8, min: 1, max: 100 },
  outboxBackoffBaseMs: { type: 'number', env: 'ATLAS_OUTBOX_BACKOFF_BASE_MS', default: 1000, min: 1 },
  outboxBackoffMaxMs: { type: 'number', env: 'ATLAS_OUTBOX_BACKOFF_MAX_MS', default: 3600000, min: 1 },
  /** Teslim edilebilir en eski olay bu süreden eskiyse sağlık 'degraded' olur (ms). */
  outboxLagWarnMs: { type: 'number', env: 'ATLAS_OUTBOX_LAG_WARN_MS', default: 300000, min: 1000 },
  shutdownTimeoutMs: { type: 'number', env: 'ATLAS_SHUTDOWN_TIMEOUT_MS', default: 10000, min: 100 },
})
