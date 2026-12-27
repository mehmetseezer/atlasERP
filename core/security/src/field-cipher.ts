import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto'
import { InfrastructureError, ValidationError, __ } from '@atlas/kernel'

export interface FieldKey {
  /** Anahtar kimliği; şifreli değerin içinde saklanır (rotasyon için). */
  readonly id: string
  /** 32 bayt AES-256 anahtarı. */
  readonly key: Buffer
}

const PREFIX = 'enc1'
const KEY_ID = /^[A-Za-z0-9_-]{1,32}$/

/**
 * `id:base64` çiftlerini virgülle ayrılmış olarak okur (ATLAS_FIELD_KEYS). İlk anahtar etkin
 * anahtardır; diğerleri yalnızca eski değerleri çözmek içindir. Uygulama anahtarı verilmişse ondan HKDF ile
 * `app` kimlikli anahtar türetilip sona eklenir: liste boşken etkin anahtardır, sonradan ayrı anahtar
 * verildiğinde eski değerler onunla çözülmeye devam eder.
 */
export function parseFieldKeys(spec: string | undefined, appKey?: string): FieldKey[] {
  const keys: FieldKey[] = []
  for (const part of (spec ?? '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const at = part.indexOf(':')
    const id = part.slice(0, at)
    const key = Buffer.from(part.slice(at + 1), 'base64')
    if (at <= 0 || !KEY_ID.test(id)) throw new ValidationError(__('Alan şifreleme anahtarı kimliği geçersiz: "{id}"', { id }))
    if (key.length !== 32) throw new ValidationError(__('Alan şifreleme anahtarı "{id}" 32 bayt (base64) olmalı.', { id }))
    if (keys.some((k) => k.id === id)) throw new ValidationError(__('Alan şifreleme anahtarı "{id}" iki kez verilmiş.', { id }))
    keys.push({ id, key })
  }
  if (appKey && !keys.some((k) => k.id === 'app')) {
    if (appKey.length < 16) {
      if (keys.length > 0) return keys
      throw new ValidationError(__('APP_KEY alan şifrelemesi için çok kısa.'))
    }
    keys.push({ id: 'app', key: Buffer.from(hkdfSync('sha256', appKey, 'atlas', 'atlas.field-encryption.v1', 32)) })
  }
  return keys
}

/** Yeni bir anahtar üretir (atlas key:generate). */
export function generateFieldKey(id: string): string {
  if (!KEY_ID.test(id)) throw new ValidationError(__('Anahtar kimliği geçersiz: "{id}"', { id }))
  return `${id}:${randomBytes(32).toString('base64')}`
}

/**
 * Uygulama seviyesinde alan şifreleme (PDF 8.9): AES-256-GCM, rastgele 12 bayt IV, değere
 * bağlam (AAD) bağlanır; böylece şifreli değer başka bir kolona veya kayda kopyalanırsa çözülmez.
 * Biçim: `enc1:<anahtar-id>:<iv>:<şifreli+etiket>` (base64url).
 */
export class FieldCipher {
  readonly #keys: ReadonlyMap<string, Buffer>
  readonly #active: FieldKey | undefined
  readonly #indexKey: Buffer | undefined

  constructor(keys: readonly FieldKey[]) {
    this.#keys = new Map(keys.map((k) => [k.id, k.key]))
    this.#active = keys[0]
    this.#indexKey = this.#active ? Buffer.from(hkdfSync('sha256', this.#active.key, 'atlas', 'atlas.blind-index.v1', 32)) : undefined
  }

  get configured(): boolean {
    return this.#active !== undefined
  }

  get activeKeyId(): string | undefined {
    return this.#active?.id
  }

  /** Etkin anahtarla şifrelenmiş değerlerin ön eki. */
  get activePrefix(): string {
    return `${PREFIX}:${this.#require().id}:`
  }

  encrypt(plaintext: string, context: string): string {
    const active = this.#require()
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', active.key, iv)
    cipher.setAAD(Buffer.from(context, 'utf8'))
    const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final(), cipher.getAuthTag()])
    return `${PREFIX}:${active.id}:${iv.toString('base64url')}:${body.toString('base64url')}`
  }

  decrypt(value: string, context: string): string {
    const [prefix, keyId, ivText, bodyText, extra] = value.split(':')
    if (prefix !== PREFIX || !keyId || !ivText || !bodyText || extra !== undefined) throw new ValidationError(__('Şifreli değer biçimi geçersiz.'))
    const key = this.#keys.get(keyId)
    if (!key) throw new InfrastructureError(`Şifre çözme anahtarı yok: "${keyId}"`)
    const body = Buffer.from(bodyText, 'base64url')
    if (body.length < 16) throw new ValidationError(__('Şifreli değer biçimi geçersiz.'))
    try {
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivText, 'base64url'))
      decipher.setAAD(Buffer.from(context, 'utf8'))
      decipher.setAuthTag(body.subarray(body.length - 16))
      return Buffer.concat([decipher.update(body.subarray(0, body.length - 16)), decipher.final()]).toString('utf8')
    } catch {
      throw new InfrastructureError('Şifreli değer çözülemedi (anahtar veya bağlam uyuşmuyor ya da değer değiştirilmiş).')
    }
  }

  /** Değer etkin anahtardan farklı bir anahtarla mı şifrelenmiş (rotasyon gerekli). */
  needsRotation(value: string): boolean {
    return value.split(':')[1] !== this.#require().id
  }

  isEncrypted(value: unknown): value is string {
    return typeof value === 'string' && value.startsWith(`${PREFIX}:`)
  }

  /**
   * Eşitlik araması için kör indeks (HMAC-SHA256): şifreli alanda "bu TCKN var mı" sorusunu
   * değeri açmadan yanıtlar. Normalleştirme çağıranın işidir. Etkin anahtar değişirse indeks yeniden hesaplanmalıdır.
   */
  blindIndex(value: string, context: string): string {
    if (!this.#indexKey) this.#require()
    return createHmac('sha256', this.#indexKey!).update(context).update('\u0000').update(value).digest('base64url')
  }

  /** Sabit zamanlı karşılaştırma yardımcı fonksiyonu. */
  static equal(a: string, b: string): boolean {
    const x = Buffer.from(a)
    const y = Buffer.from(b)
    return x.length === y.length && timingSafeEqual(x, y)
  }

  #require(): FieldKey {
    if (!this.#active) throw new InfrastructureError('Alan şifreleme anahtarı yapılandırılmamış (ATLAS_FIELD_KEYS veya APP_KEY).')
    return this.#active
  }
}
