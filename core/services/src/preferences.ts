import { AuthorizationError, DATE_FORMATS, NUMBER_FORMATS, PAGE_SIZES, ValidationError, __, type DisplayPreferences } from '@atlas/kernel'
import type { ExecutionContext } from '@atlas/core-kernel'
import type { TransactionManager } from '@atlas/core-data'

/** Kişisel tercihler ve alabilecekleri değerler. `locale` için kurulu diller geçerlidir. */
const VALUES = {
  locale: undefined,
  numberFormat: Object.keys(NUMBER_FORMATS),
  dateFormat: Object.keys(DATE_FORMATS),
  theme: ['system', 'light', 'dark'],
  motion: ['full', 'reduced'],
  pageSize: PAGE_SIZES.map(String),
} as const satisfies Record<string, readonly string[] | undefined>

export type PreferenceKey = keyof typeof VALUES
export const PREFERENCE_KEYS = Object.keys(VALUES) as PreferenceKey[]
/** Yalnızca kullanıcının seçtikleri; seçilmeyen tercih varsayılana uyar. */
export type UserPreferences = Readonly<Partial<Record<PreferenceKey, string>>>

export interface PreferenceServiceOptions {
  readonly tx: TransactionManager
  readonly context: ExecutionContext
  readonly locales: () => readonly string[]
}

/** Kullanıcının kendi ayarları (ADR-0065). Tercih kullanıcıya aittir: şirkete ve tarayıcıya bağlı değildir. */
export class PreferenceService {
  readonly #o: PreferenceServiceOptions

  constructor(options: PreferenceServiceOptions) {
    this.#o = options
  }

  /** Artık geçerli olmayan değer (kaldırılan dil) yok sayılır. */
  async of(userId: string): Promise<UserPreferences> {
    const rows = await this.#o.tx.connectionForRead().all<{ name: string; value: string }>('SELECT name, value FROM core_user_preferences WHERE user_id = ?', [userId])
    return Object.fromEntries(rows.filter((r) => this.#valid(r.name, r.value)).map((r) => [r.name, r.value]))
  }

  /** Oturumdaki kullanıcının verilen tercihlerini kaydeder; boş değer seçimi kaldırır, verilmeyen tercih değişmez. */
  async save(changes: UserPreferences): Promise<void> {
    const userId = this.#o.context.current()?.principal?.userId
    if (!userId) throw new AuthorizationError(__('Kişisel ayarlar yalnızca kullanıcılar içindir.'))
    const entries = Object.entries(changes)
    const issues = entries.filter(([name, value]) => value !== '' && !this.#valid(name, value)).map(([path]) => ({ path, message: __('listeden bir değer seçin') }))
    if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
    const now = this.#o.context.now().toISOString()
    await this.#o.tx.transaction(async ({ connection }) => {
      for (const [name, value] of entries)
        if (value === '') await connection.run('DELETE FROM core_user_preferences WHERE user_id = ? AND name = ?', [userId, name])
        else
          await connection.run(
            'INSERT INTO core_user_preferences (user_id, name, value, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (user_id, name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
            [userId, name, value, now]
          )
    })
  }

  #valid(name: string, value: string): boolean {
    if (name === 'locale') return this.#o.locales().includes(value)
    return Object.hasOwn(VALUES, name) && (VALUES[name as PreferenceKey] as readonly string[]).includes(value)
  }
}

/** Gösterim biçimleri; istek bağlamında taşınır. */
export const displayOf = (p: UserPreferences): DisplayPreferences => ({
  numberFormat: p.numberFormat as DisplayPreferences['numberFormat'],
  dateFormat: p.dateFormat as DisplayPreferences['dateFormat'],
  pageSize: p.pageSize ? Number(p.pageSize) : undefined,
})
