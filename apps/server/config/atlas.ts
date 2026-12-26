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
  /** Aynı anda çalışan okuma sorgusu sayısı; web ve worker süreçlerinde her biri ayrı iş parçacığıdır (ADR-0056). */
  dbReaders: { type: 'number', env: 'ATLAS_DB_READERS', default: 4, min: 1, max: 32 },
  dbBusyTimeoutMs: { type: 'number', env: 'ATLAS_DB_BUSY_TIMEOUT_MS', default: 5000, min: 0 },
  /** Yazma kilidini bekleme üst sınırı; aşılırsa istek 503 alır (0 = sınırsız). */
  dbWriteLockTimeoutMs: { type: 'number', env: 'ATLAS_DB_WRITE_LOCK_TIMEOUT_MS', default: 10000, min: 0 },
  /** Yazma kilidini bu süreden uzun tutan transaction uyarı logu üretir (0 = kapalı). */
  dbSlowTransactionMs: { type: 'number', env: 'ATLAS_DB_SLOW_TRANSACTION_MS', default: 2000, min: 0 },
  /** Geliştirmede NORMAL, üretimde FULL önerilir (PDF 7.2; ADR'de kesinleşir). */
  dbSynchronous: { type: 'enum', env: 'ATLAS_DB_SYNCHRONOUS', values: ['NORMAL', 'FULL'], default: 'NORMAL' },
  /** PDF 8: yedekler ayrı ve izinli dizinde (upgrade öncesi otomatik yedek buraya yazılır). */
  backupDir: { type: 'string', env: 'ATLAS_BACKUP_DIR', default: 'var/backups' },
  /** Otomatik tam yedek (ADR-0055): cron ifadesi (İstanbul saati) ya da `off`; saklanan otomatik yedek sayısı. */
  backupCron: { type: 'string', env: 'ATLAS_BACKUP_CRON', default: '0 2 * * *' },
  backupKeep: { type: 'number', env: 'ATLAS_BACKUP_KEEP', default: 14, min: 1, max: 1000 },
  /** Dosya deposu (ekler) kök dizini (PDF: Storage, var/storage). */
  storageDir: { type: 'string', env: 'ATLAS_STORAGE_DIR', default: 'var/storage' },
  /** Azami ek boyutu (MB) ve izin verilen uzantılar (virgülle; boşsa varsayılan liste). */
  uploadMaxMb: { type: 'number', env: 'ATLAS_UPLOAD_MAX_MB', default: 20, min: 1 },
  uploadExtensions: { type: 'string', env: 'ATLAS_UPLOAD_EXTENSIONS', optional: true },
  /** İş kuyruğu (PDF: Queue): polling aralığı, azami deneme ve tamamlanan işlerin saklama süresi (gün). */
  jobsPollMs: { type: 'number', env: 'ATLAS_JOBS_POLL_MS', default: 1000, min: 100, max: 60000 },
  jobsMaxAttempts: { type: 'number', env: 'ATLAS_JOBS_MAX_ATTEMPTS', default: 5, min: 1, max: 100 },
  jobsRetentionDays: { type: 'number', env: 'ATLAS_JOBS_RETENTION_DAYS', default: 7, min: 1 },
  /**
   * Alan şifreleme anahtarları (PDF 8.9): `id:base64` çiftleri, virgülle; ilki etkin anahtardır.
   * Verilmezse APP_KEY'den türetilir. Üretimde ayrı anahtar önerilir (atlas key:generate).
   */
  fieldKeys: { type: 'string', env: 'ATLAS_FIELD_KEYS', secret: true, optional: true },
  appKey: { type: 'string', env: 'APP_KEY', secret: true, optional: true },
  addonsPath: { type: 'string', env: 'ATLAS_ADDONS_PATH', default: 'addons' },
  /** Virgülle ayrılmış zorunlu modüller (PDF 5.6). Base geldiğinde varsayılanı "base" olacak. */
  requiredModules: { type: 'string', env: 'ATLAS_REQUIRED_MODULES', optional: true },
  /** PDF 8.5: oturum boşta kalma ve mutlak zaman aşımı (dakika). */
  sessionIdleMinutes: { type: 'number', env: 'SESSION_IDLE_MINUTES', default: 30, min: 1 },
  sessionAbsoluteMinutes: { type: 'number', env: 'SESSION_ABSOLUTE_MINUTES', default: 720, min: 1 },
  /** PDF 8.5 deneme sınırlama: hesap ve IP başına serbest başarısız giriş denemesi. */
  authAccountFreeAttempts: { type: 'number', env: 'AUTH_ACCOUNT_FREE_ATTEMPTS', default: 5, min: 1 },
  authIpFreeAttempts: { type: 'number', env: 'AUTH_IP_FREE_ATTEMPTS', default: 20, min: 1 },
  /** İlk kilit süresi; her ek başarısızlıkta ikiye katlanır, üst sınır dakika cinsinden. */
  authBaseLockSeconds: { type: 'number', env: 'AUTH_BASE_LOCK_SECONDS', default: 30, min: 1 },
  authMaxLockMinutes: { type: 'number', env: 'AUTH_MAX_LOCK_MINUTES', default: 15, min: 1 },
  /** Giriş uçlarında (login, logout) dakikadaki istek sınırı; genel sınırdan daha sıkı. */
  authRateLimitPerMinute: { type: 'number', env: 'AUTH_RATE_LIMIT_PER_MINUTE', default: 10, min: 1 },
  /** Dışarıya açık bağlantılardan (web formu) IP başına dakikadaki gönderim sınırı (ADR-0042). */
  publicLinkRateLimitPerMinute: { type: 'number', env: 'PUBLIC_LINK_RATE_LIMIT_PER_MINUTE', default: 5, min: 1 },
  /**
   * Yalnızca geliştirme: giriş ekranı (Aşama 6) gelene kadar /_dev/login tüm
   * kayıtlı izinlere sahip bir geliştirici oturumu açar. Üretimde açılırsa
   * uygulama başlamaz.
   */
  devLogin: { type: 'boolean', env: 'ATLAS_DEV_LOGIN', default: false },
  /**
   * Yalnızca geliştirme: /_dev/builder ekranları depoya modül kodu yazar (Modül Kitapçığı 02 ·
   * Module builder). Üretimde açılırsa uygulama başlamaz.
   */
  moduleBuilder: { type: 'boolean', env: 'ATLAS_MODULE_BUILDER', default: false },
  /**
   * PDF 3.2/6.5: açıksa http profili olay, iş ve zamanlama işçilerini de çalıştırır (geliştirme, PM2).
   * Tanımlı değilse `npm start` bunları ayrı bir worker sürecinde açar (ADR-0056). `false`: worker'ı siz çalıştırırsınız.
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
  /** Teslim edilmiş (done) outbox olaylarının saklama süresi (gün). Dead olaylar otomatik silinmez. */
  outboxRetentionDays: { type: 'number', env: 'ATLAS_OUTBOX_RETENTION_DAYS', default: 7, min: 1 },
  /** Inbox (idempotency) kayıtlarının saklama süresi (gün); bekleyen/dead olaylarınki korunur. */
  inboxRetentionDays: { type: 'number', env: 'ATLAS_INBOX_RETENTION_DAYS', default: 30, min: 1 },
  /** Temizlik aralığı; scheduler (Aşama 6) gelene kadar dispatcher çalıştırır. */
  outboxPurgeIntervalMs: { type: 'number', env: 'ATLAS_OUTBOX_PURGE_INTERVAL_MS', default: 3600000, min: 60000 },
  /**
   * Bildirim e-postası (Modül Kitapçığı 02 · Bildirimler). none: kapalı; log: göndermez, loga yazar
   * (geliştirme); smtp: SMTP_* ayarlarıyla gönderir. Gönderim her zaman kuyruktan yapılır.
   */
  mailTransport: { type: 'enum', env: 'ATLAS_MAIL_TRANSPORT', values: ['none', 'log', 'smtp'], default: 'none' },
  mailFrom: { type: 'string', env: 'ATLAS_MAIL_FROM', optional: true },
  smtpHost: { type: 'string', env: 'SMTP_HOST', optional: true },
  smtpPort: { type: 'number', env: 'SMTP_PORT', default: 587, min: 1, max: 65535 },
  /** true: doğrudan TLS (465); false: STARTTLS ile yükseltme (587) zorunlu tutulur. */
  smtpSecure: { type: 'boolean', env: 'SMTP_SECURE', default: false },
  smtpUser: { type: 'string', env: 'SMTP_USER', optional: true },
  smtpPassword: { type: 'string', env: 'SMTP_PASSWORD', secret: true, optional: true },
  /** E-postadaki bağlantıların kökü. */
  appUrl: { type: 'string', env: 'APP_URL', default: 'http://localhost:3333' },
  /** PDF 14.5: canlı iletim (Transmit/SSE). Relay bildirimleri ve realtime olayları bu aralıkla okur. */
  realtimeEnabled: { type: 'boolean', env: 'ATLAS_REALTIME', default: true },
  realtimePollMs: { type: 'number', env: 'ATLAS_REALTIME_POLL_MS', default: 1000, min: 100, max: 60000 },
  shutdownTimeoutMs: { type: 'number', env: 'ATLAS_SHUTDOWN_TIMEOUT_MS', default: 10000, min: 100 },
})
