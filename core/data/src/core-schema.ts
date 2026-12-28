import { LucidConnection, splitStatements } from './connection.ts'
import type { SqliteDatabaseManager } from './database-manager.ts'

/**
 * Core'un sahip olduğu platform tabloları (PDF 7.5: core_*). Taşınabilirlik
 * kuralları: ULID TEXT kimlik, ISO-8601 TEXT tarih, AUTOINCREMENT yok,
 * JSON TEXT olarak (PDF 7.3).
 */
const CORE_SCHEMA_STEPS: ReadonlyArray<{ id: string; sql: string }> = [
  {
    id: '0001_core_modules',
    sql: `
      CREATE TABLE IF NOT EXISTS core_modules (
        id TEXT PRIMARY KEY NOT NULL,
        version TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('INSTALLED','ENABLED','DISABLED','UNINSTALLED')),
        installed_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );`,
  },
  {
    id: '0002_core_migrations',
    sql: `
      CREATE TABLE IF NOT EXISTS core_migrations (
        module_id TEXT NOT NULL,
        name TEXT NOT NULL,
        checksum TEXT NOT NULL,
        applied_at TEXT NOT NULL,
        PRIMARY KEY (module_id, name)
      );`,
  },
  {
    id: '0003_core_outbox',
    sql: `
      CREATE TABLE IF NOT EXISTS core_outbox (
        id TEXT PRIMARY KEY NOT NULL,
        event_name TEXT NOT NULL,
        payload TEXT NOT NULL,
        company_id TEXT,
        actor_id TEXT,
        correlation_id TEXT NOT NULL,
        occurred_at TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        attempts INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS core_outbox_status_idx ON core_outbox (status, occurred_at);`,
  },
  {
    // PDF 8.5: sunucu tarafı oturum kaydı; oturum kimliği yalnızca SHA-256 özetiyle saklanır.
    id: '0004_core_sessions',
    sql: `
      CREATE TABLE IF NOT EXISTS core_sessions (
        id_hash TEXT PRIMARY KEY NOT NULL,
        data TEXT NOT NULL,
        user_id TEXT,
        created_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        idle_expires_at TEXT NOT NULL,
        absolute_expires_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS core_sessions_user_idx ON core_sessions (user_id);
      CREATE INDEX IF NOT EXISTS core_sessions_expiry_idx ON core_sessions (idle_expires_at);`,
  },
  {
    // PDF 6.3 olay zarfı + 6.4/6.5 teslimat: aggregate sırası, retry zamanı, kiralama (lease), hata.
    // Durumlar: pending → processing → done | (retry: pending) | dead.
    id: '0005_core_outbox_envelope',
    sql: `
      ALTER TABLE core_outbox ADD COLUMN event_type TEXT NOT NULL DEFAULT '';
      ALTER TABLE core_outbox ADD COLUMN event_version INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE core_outbox ADD COLUMN aggregate_id TEXT NOT NULL DEFAULT '';
      ALTER TABLE core_outbox ADD COLUMN seq INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE core_outbox ADD COLUMN causation_id TEXT;
      ALTER TABLE core_outbox ADD COLUMN available_at TEXT NOT NULL DEFAULT '';
      ALTER TABLE core_outbox ADD COLUMN locked_until TEXT;
      ALTER TABLE core_outbox ADD COLUMN last_error TEXT;
      ALTER TABLE core_outbox ADD COLUMN processed_at TEXT;
      UPDATE core_outbox SET
        event_type = rtrim(rtrim(rtrim(event_name, '0123456789'), 'v'), '.'),
        event_version = CAST(substr(event_name, length(rtrim(rtrim(rtrim(event_name, '0123456789'), 'v'), '.')) + 3) AS INTEGER),
        aggregate_id = id,
        available_at = occurred_at;
      DROP INDEX IF EXISTS core_outbox_status_idx;
      CREATE INDEX IF NOT EXISTS core_outbox_claim_idx ON core_outbox (status, available_at);
      CREATE UNIQUE INDEX IF NOT EXISTS core_outbox_aggregate_seq_idx ON core_outbox (aggregate_id, seq);`,
  },
  {
    // PDF 6.4: tüketici başına işlenmiş event_id kaydı (idempotent tüketim).
    id: '0006_core_inbox',
    sql: `
      CREATE TABLE IF NOT EXISTS core_inbox (
        consumer TEXT NOT NULL,
        event_id TEXT NOT NULL,
        processed_at TEXT NOT NULL,
        PRIMARY KEY (consumer, event_id)
      );`,
  },
  {
    // Saklama süresi temizliği: teslim edilmiş olaylar ve eski inbox kayıtları zamana göre taranır.
    id: '0007_core_retention_indexes',
    sql: `
      CREATE INDEX IF NOT EXISTS core_outbox_processed_idx ON core_outbox (status, processed_at);
      CREATE INDEX IF NOT EXISTS core_inbox_processed_idx ON core_inbox (processed_at);
      CREATE INDEX IF NOT EXISTS core_inbox_event_idx ON core_inbox (event_id);`,
  },
  {
    // Belge numaralandırma: şirket + seri + dönem başına sayaç (transaction içinde artırılır).
    // company_id '' şirketsiz (platform) seriler içindir. Şablon değişiklikleri core_sequence_overrides'ta.
    id: '0008_core_sequences',
    sql: `
      CREATE TABLE IF NOT EXISTS core_sequences (
        company_id TEXT NOT NULL,
        code TEXT NOT NULL,
        period_key TEXT NOT NULL,
        last_value INTEGER NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (company_id, code, period_key)
      );
      CREATE TABLE IF NOT EXISTS core_sequence_overrides (
        company_id TEXT NOT NULL,
        code TEXT NOT NULL,
        pattern TEXT NOT NULL,
        reset TEXT NOT NULL CHECK (reset IN ('never','yearly','monthly')),
        updated_at TEXT NOT NULL,
        PRIMARY KEY (company_id, code)
      );`,
  },
  {
    // Command tekrar koruması: aynı command + şirket + anahtar için ilk sonucu saklar.
    id: '0009_core_idempotency',
    sql: `
      CREATE TABLE IF NOT EXISTS core_idempotency (
        command TEXT NOT NULL,
        company_id TEXT NOT NULL,
        key TEXT NOT NULL,
        request_hash TEXT NOT NULL,
        result TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (command, company_id, key)
      );
      CREATE INDEX IF NOT EXISTS core_idempotency_created_idx ON core_idempotency (created_at);`,
  },
  {
    // Audit (PDF 8.11): append-only; UPDATE/DELETE tetikleyiciyle engellenir. hash = sha256(prev_hash + kayıt).
    id: '0010_core_audit_log',
    sql: `
      CREATE TABLE IF NOT EXISTS core_audit_log (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT NOT NULL UNIQUE,
        occurred_at TEXT NOT NULL,
        company_id TEXT,
        actor_id TEXT,
        auth_method TEXT,
        action TEXT NOT NULL,
        resource_type TEXT,
        resource_id TEXT,
        outcome TEXT NOT NULL CHECK (outcome IN ('success','denied','failed')),
        reason TEXT,
        ip TEXT,
        user_agent TEXT,
        correlation_id TEXT,
        changes TEXT,
        prev_hash TEXT NOT NULL,
        hash TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS core_audit_resource_idx ON core_audit_log (resource_type, resource_id, seq);
      CREATE INDEX IF NOT EXISTS core_audit_company_idx ON core_audit_log (company_id, occurred_at);
      CREATE INDEX IF NOT EXISTS core_audit_actor_idx ON core_audit_log (actor_id, occurred_at);
      CREATE TRIGGER IF NOT EXISTS core_audit_log_no_update BEFORE UPDATE ON core_audit_log
        BEGIN SELECT RAISE(ABORT, 'core_audit_log append-only'); END;
      CREATE TRIGGER IF NOT EXISTS core_audit_log_no_delete BEFORE DELETE ON core_audit_log
        BEGIN SELECT RAISE(ABORT, 'core_audit_log append-only'); END;`,
  },
  {
    // Dosya deposu meta verisi; içerik var/storage altında (BlobStore portu). Dosyalar silinmez, gizlenir.
    id: '0011_core_files',
    sql: `
      CREATE TABLE IF NOT EXISTS core_files (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL,
        name TEXT NOT NULL,
        mime TEXT NOT NULL,
        size INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        storage_key TEXT NOT NULL UNIQUE,
        created_by TEXT,
        created_at TEXT NOT NULL,
        hidden_at TEXT,
        hidden_by TEXT
      );
      CREATE INDEX IF NOT EXISTS core_files_company_idx ON core_files (company_id, created_at);`,
  },
  {
    // Etkinlik akışı: yorum, sistem notu, ek. Alan ve durum değişiklikleri audit'ten okunur.
    id: '0012_core_activity',
    sql: `
      CREATE TABLE IF NOT EXISTS core_activity (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL,
        resource_type TEXT NOT NULL,
        resource_id TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('comment','note','attachment')),
        body TEXT,
        file_id TEXT REFERENCES core_files (id),
        mentions TEXT,
        actor_id TEXT,
        created_at TEXT NOT NULL,
        hidden_at TEXT,
        hidden_by TEXT
      );
      CREATE INDEX IF NOT EXISTS core_activity_resource_idx ON core_activity (company_id, resource_type, resource_id, created_at);
      CREATE TABLE IF NOT EXISTS core_followers (
        company_id TEXT NOT NULL,
        resource_type TEXT NOT NULL,
        resource_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (company_id, resource_type, resource_id, user_id)
      );
      CREATE INDEX IF NOT EXISTS core_followers_user_idx ON core_followers (user_id);`,
  },
  {
    // Kuyruk (PDF: Queue): BEGIN IMMEDIATE + UPDATE … RETURNING ile claim. Zamanlayıcı kilidi tekil çalışma içindir.
    id: '0013_core_jobs',
    sql: `
      CREATE TABLE IF NOT EXISTS core_jobs (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        company_id TEXT,
        actor_id TEXT,
        correlation_id TEXT NOT NULL,
        payload TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('pending','processing','done','dead')),
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL,
        unique_key TEXT,
        available_at TEXT NOT NULL,
        locked_until TEXT,
        last_error TEXT,
        created_at TEXT NOT NULL,
        finished_at TEXT
      );
      CREATE INDEX IF NOT EXISTS core_jobs_claim_idx ON core_jobs (status, available_at);
      CREATE INDEX IF NOT EXISTS core_jobs_finished_idx ON core_jobs (status, finished_at);
      CREATE UNIQUE INDEX IF NOT EXISTS core_jobs_unique_idx ON core_jobs (name, ifnull(company_id, ''), unique_key)
        WHERE unique_key IS NOT NULL AND status IN ('pending','processing');
      CREATE TABLE IF NOT EXISTS core_schedule_locks (
        name TEXT PRIMARY KEY,
        last_run_at TEXT,
        locked_until TEXT,
        owner TEXT
      );`,
  },
  {
    // Gizli değer kasası (PDF 8.9): şirket başına adlandırılmış sırlar, alan şifrelemesiyle saklanır.
    // company_id '' platform geneli sırlar içindir.
    id: '0014_core_secrets',
    sql: `
      CREATE TABLE IF NOT EXISTS core_secrets (
        company_id TEXT NOT NULL,
        name TEXT NOT NULL,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        updated_by TEXT,
        PRIMARY KEY (company_id, name)
      );`,
  },
  {
    // Tarihli parametreler (Modül Kitapçığı: mevzuat oranları koda yazılmaz). company_id '' platform genelidir.
    id: '0015_core_parameters',
    sql: `
      CREATE TABLE IF NOT EXISTS core_parameters (
        company_id TEXT NOT NULL,
        key TEXT NOT NULL,
        valid_from TEXT NOT NULL,
        value TEXT NOT NULL,
        note TEXT,
        created_at TEXT NOT NULL,
        created_by TEXT,
        PRIMARY KEY (company_id, key, valid_from)
      );`,
  },
  {
    // Bildirimler (Modül Kitapçığı 2): uygulama içi kutu ve kullanıcı tercihleri (olay türü × kanal).
    id: '0016_core_notifications',
    sql: `
      CREATE TABLE IF NOT EXISTS core_notifications (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT,
        link TEXT,
        resource_type TEXT,
        resource_id TEXT,
        actor_id TEXT,
        created_at TEXT NOT NULL,
        read_at TEXT
      );
      CREATE INDEX IF NOT EXISTS core_notifications_user_idx ON core_notifications (user_id, company_id, read_at, created_at);
      CREATE TABLE IF NOT EXISTS core_notification_prefs (
        user_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        channel TEXT NOT NULL CHECK (channel IN ('in_app','email')),
        enabled INTEGER NOT NULL,
        PRIMARY KEY (user_id, kind, channel)
      );`,
  },
  {
    // Kayıtlı liste görünümleri: kullanıcıya özel veya şirket içinde paylaşılan filtre/kolon/sıralama durumu.
    id: '0017_core_saved_views',
    sql: `
      CREATE TABLE IF NOT EXISTS core_saved_views (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        list_key TEXT NOT NULL,
        name TEXT NOT NULL,
        state TEXT NOT NULL,
        shared INTEGER NOT NULL DEFAULT 0,
        is_default INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS core_saved_views_list_idx ON core_saved_views (company_id, list_key, owner_id);`,
  },
  {
    id: '0018_core_credentials',
    sql: `
      CREATE TABLE IF NOT EXISTS core_credentials (
        user_id TEXT PRIMARY KEY NOT NULL,
        password_hash TEXT NOT NULL,
        must_change INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );`,
  },
  {
    // Kullanılmış bir serinin şablon değişikliği bir sonraki dönemden geçerli olur (base kural 7).
    id: '0019_core_sequence_pending',
    sql: `
      ALTER TABLE core_sequence_overrides ADD COLUMN pending_pattern TEXT;
      ALTER TABLE core_sequence_overrides ADD COLUMN pending_reset TEXT CHECK (pending_reset IS NULL OR pending_reset IN ('never','yearly','monthly'));
      ALTER TABLE core_sequence_overrides ADD COLUMN pending_from TEXT;`,
  },
  {
    // ADR-0010: tipli, şirket kapsamlı özel alanlar. Tanım ve değer ayrı tablodadır; sahip tabloya kolon eklenmez.
    // Değerler tipli kolonlarda tutulur (JSON içinde sorgu yok); çoklu seçim her seçenek için bir satırdır.
    id: '0020_core_custom_fields',
    sql: `
      CREATE TABLE IF NOT EXISTS core_custom_fields (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL,
        resource_type TEXT NOT NULL,
        code TEXT NOT NULL,
        label TEXT NOT NULL,
        type TEXT NOT NULL CHECK (type IN ('text','longtext','integer','decimal','date','boolean','select','multiselect','link')),
        required INTEGER NOT NULL DEFAULT 0,
        filterable INTEGER NOT NULL DEFAULT 0,
        options TEXT,
        min_value INTEGER,
        max_value INTEGER,
        max_length INTEGER,
        scale INTEGER,
        link_type TEXT,
        help TEXT,
        sequence INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS core_custom_fields_code_uq ON core_custom_fields (company_id, resource_type, code);
      CREATE TABLE IF NOT EXISTS core_custom_values (
        company_id TEXT NOT NULL,
        resource_type TEXT NOT NULL,
        resource_id TEXT NOT NULL,
        field_id TEXT NOT NULL REFERENCES core_custom_fields (id),
        seq INTEGER NOT NULL DEFAULT 0,
        value_text TEXT,
        value_int INTEGER,
        value_date TEXT,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (company_id, field_id, resource_id, seq)
      );
      CREATE INDEX IF NOT EXISTS core_custom_values_resource_idx ON core_custom_values (company_id, resource_type, resource_id);
      CREATE INDEX IF NOT EXISTS core_custom_values_text_idx ON core_custom_values (company_id, field_id, value_text);
      CREATE INDEX IF NOT EXISTS core_custom_values_int_idx ON core_custom_values (company_id, field_id, value_int);
      CREATE INDEX IF NOT EXISTS core_custom_values_date_idx ON core_custom_values (company_id, field_id, value_date);`,
  },
  {
    // PDF 8.5 API token: 256 bit rastgele, yalnızca SHA-256 özeti saklanır; kapsam (ability) listesi,
    // son kullanma, iptal ve son kullanım zamanı. Token bir kullanıcıya ve tek şirkete bağlıdır.
    id: '0021_core_api_tokens',
    sql: `
      CREATE TABLE IF NOT EXISTS core_api_tokens (
        id TEXT PRIMARY KEY NOT NULL,
        user_id TEXT NOT NULL,
        company_id TEXT NOT NULL,
        name TEXT NOT NULL,
        token_hash TEXT NOT NULL,
        prefix TEXT NOT NULL,
        abilities TEXT NOT NULL,
        expires_at TEXT,
        last_used_at TEXT,
        revoked_at TEXT,
        created_at TEXT NOT NULL,
        created_by TEXT
      );
      CREATE UNIQUE INDEX IF NOT EXISTS core_api_tokens_hash_uq ON core_api_tokens (token_hash);
      CREATE INDEX IF NOT EXISTS core_api_tokens_user_idx ON core_api_tokens (user_id, company_id);`,
  },
  {
    // Kayda bağlı yazışma (ADR-0024): kayıttan yazılan e-postalar ve gönderim durumları. message_id, gelen
    // yanıtın iletiye bağlanabilmesi için saklanır.
    id: '0022_core_messages',
    sql: `
      CREATE TABLE IF NOT EXISTS core_messages (
        id TEXT PRIMARY KEY NOT NULL,
        company_id TEXT NOT NULL,
        resource_type TEXT NOT NULL,
        resource_id TEXT NOT NULL,
        recipient TEXT NOT NULL,
        subject TEXT NOT NULL,
        body TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('queued','sent','failed')),
        error TEXT,
        message_id TEXT NOT NULL,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        sent_at TEXT
      );
      CREATE UNIQUE INDEX IF NOT EXISTS core_messages_message_uq ON core_messages (message_id);
      CREATE INDEX IF NOT EXISTS core_messages_resource_idx ON core_messages (company_id, resource_type, resource_id, created_at);`,
  },
  {
    // İletinin ekleri: core_files kimliklerinin JSON listesi
    id: '0023_core_message_attachments',
    sql: `ALTER TABLE core_messages ADD COLUMN attachments TEXT NOT NULL DEFAULT '[]';`,
  },
  {
    // Dışarıya açık bağlantılar (ADR-0042): anahtar şirketi ve kaydı belirler
    id: '0024_core_public_links',
    sql: `
      CREATE TABLE IF NOT EXISTS core_public_links (
        token TEXT PRIMARY KEY NOT NULL,
        company_id TEXT NOT NULL,
        resource_type TEXT NOT NULL,
        resource_id TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS core_public_links_resource_uq ON core_public_links (company_id, resource_type, resource_id);`,
  },
  {
    // Modülün kendi dosyaları (ör. ürün görseli): dosyayı yazan modül. Kayda eklenen (Ekler) dosyada boştur.
    id: '0025_core_files_owner',
    sql: `ALTER TABLE core_files ADD COLUMN owner TEXT;`,
  },
  {
    // Parola sıfırlama bağlantısı (ADR-0057): kullanıcı başına bir tane, yalnızca özeti saklanır.
    id: '0026_core_password_resets',
    sql: `
      CREATE TABLE IF NOT EXISTS core_password_resets (
        user_id TEXT PRIMARY KEY NOT NULL,
        token_hash TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS core_password_resets_token_uq ON core_password_resets (token_hash);`,
  },
  {
    // Kullanıcının gördüğü tanıtım turu adımları (ADR-0062)
    id: '0027_core_tour_seen',
    sql: `
      CREATE TABLE IF NOT EXISTS core_tour_seen (
        user_id TEXT NOT NULL,
        item TEXT NOT NULL,
        seen_at TEXT NOT NULL,
        PRIMARY KEY (user_id, item)
      );`,
  },
  {
    // Kullanıcının kendi ayarları (ADR-0065): dil, biçimler, görünüm; satır yoksa varsayılan geçerlidir
    id: '0028_core_user_preferences',
    sql: `
      CREATE TABLE IF NOT EXISTS core_user_preferences (
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (user_id, name)
      );`,
  },
  {
    // Profil resmi (ADR-0066): kullanıcı başına bir tane; dosyası şirkete bağlı değildir (core_files.company_id boş)
    id: '0029_core_user_photos',
    sql: `
      CREATE TABLE IF NOT EXISTS core_user_photos (
        user_id TEXT PRIMARY KEY NOT NULL,
        file_id TEXT NOT NULL REFERENCES core_files (id),
        updated_at TEXT NOT NULL
      );`,
  },
]

export const CORE_TABLES = [
  'core_modules',
  'core_migrations',
  'core_outbox',
  'core_sessions',
  'core_inbox',
  'core_sequences',
  'core_sequence_overrides',
  'core_idempotency',
  'core_audit_log',
  'core_files',
  'core_activity',
  'core_messages',
  'core_public_links',
  'core_followers',
  'core_custom_fields',
  'core_custom_values',
  'core_jobs',
  'core_schedule_locks',
  'core_secrets',
  'core_credentials',
  'core_password_resets',
  'core_parameters',
  'core_notifications',
  'core_notification_prefs',
  'core_api_tokens',
  'core_saved_views',
  'core_tour_seen',
  'core_user_preferences',
  'core_user_photos',
  'core_schema',
] as const

/**
 * Core şemasını idempotent olarak kurar; her adım kendi yazma transaction'ında
 * çalışır ve core_schema'ya işlenir. Başlangıçta, modüller yüklenmeden önce çağrılır.
 */
export async function ensureCoreSchema(db: SqliteDatabaseManager, now: () => Date): Promise<string[]> {
  const release = await db.acquireWriteLock()
  try {
    await db.writer.run(
      `CREATE TABLE IF NOT EXISTS core_schema (id TEXT PRIMARY KEY NOT NULL, applied_at TEXT NOT NULL)`
    )
    const applied = new Set((await db.writer.all<{ id: string }>('SELECT id FROM core_schema')).map((r) => r.id))
    const newlyApplied: string[] = []
    for (const step of CORE_SCHEMA_STEPS) {
      if (applied.has(step.id)) continue
      const trx = await db.beginWrite()
      const connection = new LucidConnection(trx, false)
      try {
        for (const statement of splitStatements(step.sql)) await connection.run(statement)
        await connection.run('INSERT INTO core_schema (id, applied_at) VALUES (?, ?)', [step.id, now().toISOString()])
        await trx.commit()
        newlyApplied.push(step.id)
      } catch (error) {
        if (!trx.isCompleted) await trx.rollback()
        throw error
      }
    }
    return newlyApplied
  } finally {
    release()
  }
}
