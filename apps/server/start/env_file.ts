/**
 * `apps/server/.env` içindeki APP_KEY okunamadığında nedenini söyler ve eksik anahtarı üretir. Yalnızca dosya
 * adlarına ve APP_KEY satırının dolu olup olmadığına bakar; anahtarın değeri hiçbir iletiye yazılmaz.
 */
import { __ } from '@atlas/kernel'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'

export const SERVER_ROOT = fileURLToPath(new URL('../', import.meta.url))
const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url))

export const ENV_KEY_COMMAND = 'npm run env:key'

export interface EnvFolders {
  readonly server: string
  readonly repo: string
}
const FOLDERS: EnvFolders = { server: SERVER_ROOT, repo: REPO_ROOT }

/** Not Defteri ve PowerShell dosyayı UTF-16 kaydedebilir; .env okuyucusu yalnızca UTF-8 bilir. */
const isUtf16 = (bytes: Buffer) => bytes.subarray(0, 200).includes(0) || (bytes[0] === 0xff && bytes[1] === 0xfe)

const readKey = (text: string) => parseEnv(text.trim()).APP_KEY ?? ''

/** Değer taşıyan APP_KEY satırı (yorum satırı ve `APP_KEY: değer` yazımı dahil); okuyucunun görmediğini de bulur. */
const hasWrittenKey = (text: string) => /^[ \t\uFEFF]*(?:#[ \t]*)?(?:export[ \t]+)?APP_KEY[ \t]*[=:][ \t]*(?!["']{2})\S/im.test(text)

/** Dosyadaki anahtar neden okunamıyor? Dosya sağlamsa undefined döner. */
function problemIn(path: string): string | undefined {
  const bytes = readFileSync(path)
  if (isUtf16(bytes)) return __('{path} UTF-16 olarak kaydedilmiş, okunamıyor. Not Defteri\'nde Farklı kaydet > Kodlama: UTF-8 seçip yeniden kaydedin.', { path })
  const text = bytes.toString('utf8')
  if (readKey(text)) return undefined
  if (hasWrittenKey(text))
    return (
      __('{path} içinde APP_KEY yazılı ama boş okunuyor. Dosyada tek bir APP_KEY satırı olmalı, başında # bulunmamalı ve ', { path }) +
      __('APP_KEY=değer biçiminde yazılmalı; altta kalan boş APP_KEY= satırını silin. Değerde # varsa değeri çift tırnağa alın.')
    )
  return __('{path} içinde APP_KEY boş ya da yok. Anahtar üretip yazmak için: {ENV_KEY_COMMAND}', { path, ENV_KEY_COMMAND })
}

/** APP_KEY okunamadığında kullanıcıya gösterilecek neden ve çözüm. */
export function explainMissingAppKey(folders: EnvFolders = FOLDERS): string {
  const target = join(folders.server, '.env')
  if (existsSync(target)) {
    const problem = problemIn(target)
    if (problem) return problem
    // .env sağlamken anahtar boşsa öncelikli dosya ya da ortam değişkeni onu eziyordur.
    return __('{target} içindeki APP_KEY, boş bir APP_KEY taşıyan .env.local dosyası ya da ortam değişkeni tarafından eziliyor. Onu silin.', { target })
  }
  const misplaced = misplacedEnvFile(folders)
  if (misplaced) return __('Ayar dosyası yanlış yerde ya da adda: {misplaced}\nŞuraya, tam bu adla taşıyın: {target}', { misplaced, target })
  return __('{target} bulunamadı. Dosyayı oluşturup anahtarı yazmak için: {ENV_KEY_COMMAND}', { target, ENV_KEY_COMMAND })
}

/** Windows uzantıyı gizlediği için `.env` çoğu zaman `.env.txt` olur; dosya depo köküne de konabiliyor. */
function misplacedEnvFile({ server, repo }: EnvFolders): string | undefined {
  return [join(server, '.env.txt'), join(server, 'env'), join(server, 'env.txt'), join(repo, '.env'), join(repo, '.env.txt')].find((p) => existsSync(p))
}

export type AppKeyResult = { readonly state: 'created' | 'filled' | 'present'; readonly path: string } | { readonly state: 'blocked'; readonly reason: string }

/**
 * Eksik APP_KEY'i üretip `.env` dosyasına yazar; dosya yoksa `.env.example`den oluşturur. Var olan anahtara dokunmaz:
 * şifreli alanlar yalnızca eski anahtarla okunur. Kullanıcının düzeltmesi gereken durumda dosyayı değiştirmez.
 */
export function ensureAppKey(folders: EnvFolders = FOLDERS): AppKeyResult {
  const path = join(folders.server, '.env')
  const exists = existsSync(path)
  if (!exists && misplacedEnvFile(folders)) return { state: 'blocked', reason: explainMissingAppKey(folders) }

  const source = exists ? path : join(folders.server, '.env.example')
  const bytes = readFileSync(source)
  const text = bytes.toString('utf8')
  if (exists && !isUtf16(bytes) && readKey(text)) return { state: 'present', path }
  if (isUtf16(bytes) || hasWrittenKey(text)) return { state: 'blocked', reason: problemIn(source)! }

  const line = `APP_KEY=${randomBytes(32).toString('base64url')}`
  const blank = /^([ \t\uFEFF]*)(?:export[ \t]+)?APP_KEY[ \t]*=[^\r\n]*/gm
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const next = blank.test(text) ? text.replace(blank, `$1${line}`) : `${text}${text === '' || text.endsWith('\n') ? '' : eol}${line}${eol}`
  writeFileSync(path, next, { mode: 0o600 })
  return { state: exists ? 'filled' : 'created', path }
}
