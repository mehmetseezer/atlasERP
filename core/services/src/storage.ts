import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { NotFoundError, ValidationError, type IdGenerator, __ } from '@atlas/kernel'
import type { ExecutionContext } from '@atlas/core-kernel'
import type { TransactionManager } from '@atlas/core-data'
import type { FileAccess } from '@atlas/sdk'
import { thumbnailOf } from './images.ts'

/** Dosya içeriği portu (PDF: Storage, yerel dosya sistemi; ileride nesne deposu). */
export interface BlobStore {
  put(key: string, data: Uint8Array): Promise<void>
  read(key: string): Promise<Buffer>
  delete(key: string): Promise<void>
  list(): AsyncIterable<{ key: string; modifiedAt: Date }>
}

/** Depolama anahtarı biçimi; `..` ve mutlak yol içeremez. */
export const STORAGE_KEY = /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/

/** var/storage altında anahtar → dosya. Yazma geçici dosya + rename ile atomiktir. */
export class LocalBlobStore implements BlobStore {
  readonly #root: string

  constructor(root: string) {
    this.#root = resolve(root)
  }

  #path(key: string): string {
    if (!STORAGE_KEY.test(key)) throw new ValidationError(__('Geçersiz depolama anahtarı: {key}', { key }))
    const path = resolve(this.#root, key)
    if (!path.startsWith(this.#root + sep)) throw new ValidationError(__('Geçersiz depolama anahtarı: {key}', { key }))
    return path
  }

  async put(key: string, data: Uint8Array): Promise<void> {
    const path = this.#path(key)
    await mkdir(dirname(path), { recursive: true, mode: 0o700 })
    const tmp = `${path}.tmp-${process.pid}-${Date.now()}`
    await writeFile(tmp, data, { mode: 0o600, flag: 'wx' })
    await rename(tmp, path)
  }

  async read(key: string): Promise<Buffer> {
    try {
      return await readFile(this.#path(key))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new NotFoundError(__('Dosya içeriği bulunamadı.'))
      throw error
    }
  }

  async delete(key: string): Promise<void> {
    await rm(this.#path(key), { force: true })
  }

  async *list(): AsyncIterable<{ key: string; modifiedAt: Date }> {
    let entries
    try {
      entries = await readdir(this.#root, { recursive: true, withFileTypes: true })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
      throw error
    }
    for (const entry of entries) {
      if (!entry.isFile() || entry.name.includes('.tmp-')) continue
      const full = join(entry.parentPath, entry.name)
      const key = relative(this.#root, full).split(sep).join('/')
      if (STORAGE_KEY.test(key)) yield { key, modifiedAt: (await stat(full)).mtime }
    }
  }
}

/** Uzantı → MIME ve (varsa) dosya başı imzası. İstemcinin bildirdiği MIME'a güvenilmez. */
const TYPES: Record<string, { mime: string; magic?: readonly number[][] }> = {
  pdf: { mime: 'application/pdf', magic: [[0x25, 0x50, 0x44, 0x46]] },
  png: { mime: 'image/png', magic: [[0x89, 0x50, 0x4e, 0x47]] },
  jpg: { mime: 'image/jpeg', magic: [[0xff, 0xd8, 0xff]] },
  jpeg: { mime: 'image/jpeg', magic: [[0xff, 0xd8, 0xff]] },
  gif: { mime: 'image/gif', magic: [[0x47, 0x49, 0x46, 0x38]] },
  webp: { mime: 'image/webp', magic: [[0x52, 0x49, 0x46, 0x46]] },
  txt: { mime: 'text/plain' },
  csv: { mime: 'text/csv' },
  xml: { mime: 'application/xml' },
  zip: { mime: 'application/zip', magic: [[0x50, 0x4b, 0x03, 0x04]] },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', magic: [[0x50, 0x4b, 0x03, 0x04]] },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', magic: [[0x50, 0x4b, 0x03, 0x04]] },
}

export const DEFAULT_FILE_EXTENSIONS = Object.keys(TYPES)

/** Şirkete bağlı olmayan dosyaların (profil resmi) `company_id` değeri */
const PLATFORM = ''
/** Küçük resimlerin dizini. Özgün dosyadan yeniden üretilebilir; veritabanında ve yedekte yer almaz. */
const THUMBNAILS = 'thumbs/'

export interface StoredFile {
  readonly id: string
  readonly companyId: string
  readonly name: string
  readonly mime: string
  readonly size: number
  readonly sha256: string
  readonly createdBy: string | null
  readonly createdAt: string
  readonly hidden: boolean
}

export interface FileServiceOptions {
  tx: TransactionManager
  context: ExecutionContext
  ids: IdGenerator
  blobs: BlobStore
  /** Azami dosya boyutu (bayt). Varsayılan 20 MB. */
  maxBytes?: number
  /** İzin verilen uzantılar (kurulum ayarı). Varsayılan: DEFAULT_FILE_EXTENSIONS. */
  extensions?: readonly string[]
}

interface FileRow {
  id: string
  company_id: string
  name: string
  mime: string
  size: number
  sha256: string
  storage_key: string
  created_by: string | null
  created_at: string
  hidden_at: string | null
  /** Dosyayı yazan modül; kayda eklenen (Ekler) dosyada boş */
  owner: string | null
}

const toFile = (r: FileRow): StoredFile => ({
  id: r.id,
  companyId: r.company_id,
  name: r.name,
  mime: r.mime,
  size: r.size,
  sha256: r.sha256,
  createdBy: r.created_by,
  createdAt: r.created_at,
  hidden: r.hidden_at !== null,
})

/** Dosya adını güvenli hâle getirir: yol ve denetim karakterleri atılır, 150 karakterle sınırlanır. */
export function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? ''
  // eslint-disable-next-line no-control-regex
  const clean = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '').replace(/^\.+/, '').trim()
  if (!clean) throw new ValidationError(__('Dosya adı geçersiz.'))
  if (clean.length <= 150) return clean
  const dot = clean.lastIndexOf('.')
  const ext = dot > 0 && clean.length - dot <= 10 ? clean.slice(dot) : ''
  return clean.slice(0, 150 - ext.length) + ext
}

/**
 * Dosya deposu (PDF: Storage; Modül Kitapçığı 2: ekler). İçerik BlobStore'da, meta veri
 * core_files'ta şirket kapsamlı tutulur. Dosyalar silinmez, gizlenir. Transaction geri
 * alınırsa yetim kalan içerik `collectOrphans` ile temizlenir.
 */
export class FileService {
  readonly #o: FileServiceOptions
  readonly #max: number
  readonly #extensions: Set<string>

  constructor(options: FileServiceOptions) {
    this.#o = options
    this.#max = options.maxBytes ?? 20 * 1024 * 1024
    this.#extensions = new Set((options.extensions ?? DEFAULT_FILE_EXTENSIONS).map((e) => e.toLowerCase()))
  }

  store(input: { name: string; data: Uint8Array; owner?: string }): Promise<StoredFile> {
    return this.#store(input, this.#o.context.requireCompanyId())
  }

  async #store(input: { name: string; data: Uint8Array; owner?: string }, companyId: string): Promise<StoredFile> {
    const name = sanitizeFileName(input.name)
    const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : ''
    const type = TYPES[ext]
    if (!type || !this.#extensions.has(ext)) throw new ValidationError(__('Bu dosya türüne izin verilmiyor: .{ext}', { ext: ext || '?' }))
    if (input.data.byteLength === 0) throw new ValidationError(__('Dosya boş.'))
    if (input.data.byteLength > this.#max) {
      throw new ValidationError(__('Dosya çok büyük (en fazla {max} MB).', { max: Math.floor(this.#max / 1024 / 1024) }))
    }
    if (type.magic && !type.magic.some((sig) => sig.every((b, i) => input.data[i] === b))) {
      throw new ValidationError(__('Dosya içeriği uzantısıyla uyuşmuyor.'))
    }
    const id = this.#o.ids.next()
    const now = this.#o.context.now()
    const key = `${(companyId || 'platform').replace(/[^A-Za-z0-9_-]/g, '_')}/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${id}`
    const row: FileRow = {
      id,
      company_id: companyId,
      name,
      mime: type.mime,
      size: input.data.byteLength,
      sha256: createHash('sha256').update(input.data).digest('hex'),
      storage_key: key,
      created_by: this.#o.context.current()?.principal?.id ?? null,
      created_at: now.toISOString(),
      hidden_at: null,
      owner: input.owner ?? null,
    }
    await this.#o.blobs.put(key, input.data)
    try {
      await this.#o.tx.transaction((uow) =>
        uow.connection.run(
          'INSERT INTO core_files (id, company_id, name, mime, size, sha256, storage_key, created_by, created_at, owner) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [row.id, row.company_id, row.name, row.mime, row.size, row.sha256, row.storage_key, row.created_by, row.created_at, row.owner]
        )
      )
    } catch (error) {
      await this.#o.blobs.delete(key).catch(() => undefined)
      throw error
    }
    return toFile(row)
  }

  /** Aktif şirketin dosyası; gizli dosyalar yalnızca `includeHidden` ile döner. */
  async get(id: string, options: { includeHidden?: boolean } = {}): Promise<StoredFile> {
    return toFile(await this.#row(id, options.includeHidden ?? false))
  }

  async read(id: string): Promise<{ file: StoredFile; data: Buffer }> {
    return this.#content(await this.#row(id, false))
  }

  /** Resmin küçük hâli: ilk istekte üretilir ve saklanır. Resim olmayan dosyada "bulunamadı" verir. */
  async thumbnail(id: string): Promise<{ mime: string; data: Buffer }> {
    return this.#thumbnail(await this.#row(id, false))
  }

  async hide(id: string): Promise<void> {
    await this.#hide(await this.#row(id, false))
  }

  async #content(row: FileRow): Promise<{ file: StoredFile; data: Buffer }> {
    return { file: toFile(row), data: await this.#o.blobs.read(row.storage_key) }
  }

  async #thumbnail(row: FileRow): Promise<{ mime: string; data: Buffer }> {
    if (!row.mime.startsWith('image/')) throw new NotFoundError(__('Bu dosyanın küçük resmi yok.'))
    const key = `${THUMBNAILS}${row.created_at.slice(0, 7).replace('-', '/')}/${row.id}`
    const kept = await this.#o.blobs.read(key).catch(() => undefined)
    if (kept) return { mime: 'image/webp', data: kept }
    const { data } = await this.#content(row)
    let small: Buffer
    try {
      small = await thumbnailOf(data)
    } catch {
      // Açılamayan resim (bozuk ek): tarayıcı özgün dosyayla dener
      return { mime: row.mime, data }
    }
    // Aynı anda gelen iki istekten biri yazar; yazamayan da resmi döner.
    await this.#o.blobs.put(key, small).catch(() => undefined)
    return { mime: 'image/webp', data: small }
  }

  async #hide({ id }: FileRow): Promise<void> {
    await this.#o.tx.transaction((uow) =>
      uow.connection.run('UPDATE core_files SET hidden_at = ?, hidden_by = ? WHERE id = ? AND hidden_at IS NULL', [
        this.#o.context.now().toISOString(),
        this.#o.context.current()?.principal?.id ?? null,
        id,
      ])
    )
  }

  /** Modülün kendi dosyaları: başka modülün dosyası ya da kayda eklenen dosya "bulunamadı" verir. */
  accessFor(owner: string): FileAccess {
    return this.#access(owner, () => this.#o.context.requireCompanyId())
  }

  /** Şirkete bağlı olmayan dosyalar (profil resmi); yalnızca platform servisleri kullanır. */
  platformAccess(owner: string): FileAccess {
    return this.#access(owner, () => PLATFORM)
  }

  #access(owner: string, companyId: () => string): FileAccess {
    const own = async (id: string) => {
      const row = await this.#row(id, false, companyId())
      if (row.owner !== owner) throw new NotFoundError(__('Dosya bulunamadı.'))
      return row
    }
    return {
      store: async ({ name, data }) => this.#store({ name, data, owner }, companyId()),
      read: async (id) => this.#content(await own(id)),
      thumbnail: async (id) => this.#thumbnail(await own(id)),
      hide: async (id) => this.#hide(await own(id)),
    }
  }

  /** Meta verisi olmayan ve `olderThanMs`den eski içerikleri siler (geri alınan yüklemeler). */
  async collectOrphans(olderThanMs = 60 * 60 * 1000): Promise<number> {
    const cutoff = this.#o.context.now().getTime() - olderThanMs
    const reader = this.#o.tx.connectionForRead()
    let removed = 0
    for await (const blob of this.#o.blobs.list()) {
      if (blob.modifiedAt.getTime() > cutoff) continue
      const row = blob.key.startsWith(THUMBNAILS)
        ? await reader.get('SELECT 1 AS x FROM core_files WHERE id = ?', [blob.key.split('/').pop()!])
        : await reader.get('SELECT 1 AS x FROM core_files WHERE storage_key = ?', [blob.key])
      if (!row) {
        await this.#o.blobs.delete(blob.key)
        removed++
      }
    }
    return removed
  }

  async #row(id: string, includeHidden: boolean, companyId = this.#o.context.requireCompanyId()): Promise<FileRow> {
    const row = await this.#o.tx
      .connectionForRead()
      .get<FileRow>('SELECT * FROM core_files WHERE id = ? AND company_id = ?', [id, companyId])
    if (!row || (!includeHidden && row.hidden_at !== null)) throw new NotFoundError(__('Dosya bulunamadı.'))
    return row
  }
}
