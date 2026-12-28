/**
 * `npm run demo`: örnek şirketi ayrı bir veritabanına (var/demo) doldurur ve geliştirme sunucusunu onunla açar (ADR-0069).
 * `npm run dev` ile çalışan veritabanına dokunmaz. `--reset` demoyu silip bugünün tarihine göre yeniden doldurur,
 * `--fill-only` sunucuyu açmaz.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { REPO_ROOT } from '../start/kernel.ts'
import { loadEnv } from '../start/load_env.ts'
import { supervise } from './supervise.ts'

const HOST = '127.0.0.1'
const PORT = 3334
const FOLDER = join(REPO_ROOT, 'var', 'demo')
/** Doldurma bitince yazılır; yoksa yarım kalmıştır ve baştan yapılır. */
const MARKER = join(FOLDER, 'hazir.json')
const STALE_DAYS = 14

// Ortamda tanımlı değişken .env dosyasından önce gelir; demo hiçbir ayarla asıl veritabanını açamaz ve dışarı e-posta göndermez.
Object.assign(process.env, {
  ATLAS_DB_FILE: join(FOLDER, 'atlas.db'),
  ATLAS_STORAGE_DIR: join(FOLDER, 'storage'),
  ATLAS_BACKUP_DIR: join(FOLDER, 'backups'),
  ATLAS_MAIL_TRANSPORT: 'log',
  HOST,
  PORT: String(PORT),
  APP_URL: `http://${HOST}:${PORT}`,
})

const stop = (message: string): never => {
  console.error(message)
  process.exit(1)
}

/** Açık demo, dosyasını silmeden önce anlaşılmalı: Linux'ta silme sessizce başarılı olur, Windows'ta dosya kilitlidir. */
const portIsFree = () =>
  new Promise<boolean>((resolve) => {
    const probe = createServer()
    probe.once('error', () => resolve(false))
    probe.listen(PORT, HOST, () => probe.close(() => resolve(true)))
  })

const filledAt = (): Date | undefined => (existsSync(MARKER) ? new Date((JSON.parse(readFileSync(MARKER, 'utf8')) as { filledAt: string }).filledAt) : undefined)

async function fill(): Promise<void> {
  console.log('Demo şirketi dolduruluyor; yaklaşık bir dakika sürer.')
  try {
    rmSync(FOLDER, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  } catch (error) {
    stop(`${FOLDER} silinemedi; dosyayı kullanan programı kapatıp yeniden deneyin. (${(error as Error).message})`)
  }
  const { seedDemo } = await import('../demo/seed.ts')
  const { failures, unfinished } = await seedDemo({ env: { ...process.env, LOG_LEVEL: 'error' }, log: (line) => console.log(`  ${line}`) })
  // Eksik senaryo demoyu durdurmaz; kalan veri gezilebilir, neyin eksik olduğu söylenir.
  for (const { name, error } of failures) console.error(`  "${name}" senaryosu tamamlanamadı: ${(error as Error).message}`)
  for (const line of unfinished) console.error(`  tamamlanmayan iş: ${line}`)
  writeFileSync(MARKER, JSON.stringify({ filledAt: new Date().toISOString() }))
}

await loadEnv()
if (!process.env.APP_KEY) process.exit(1)
if (!(await portIsFree())) stop(`${PORT} numaralı kapı dolu: demo zaten açık olabilir. Açık olan pencerede Ctrl+C ile kapatıp yeniden deneyin.`)

const before = filledAt()
if (!before || process.argv.includes('--reset')) await fill()
else {
  const days = Math.floor((Date.now() - before.getTime()) / 86_400_000)
  if (days >= STALE_DAYS) console.log(`Demo ${days} gün önce dolduruldu. Tarihleri bugüne getirmek için: npm run demo:reset`)
}

if (!process.argv.includes('--fill-only')) {
  const { DEMO_ADMIN, DEMO_PASSWORD, STAFF } = await import('../demo/setup/company.ts')
  const login = [
    '',
    `Demo hazır: http://${HOST}:${PORT}`,
    `Yönetici: ${DEMO_ADMIN}`,
    `Parola (bütün kullanıcılarda aynı): ${DEMO_PASSWORD}`,
    `Öteki kullanıcılar: ${STAFF.map(([key]) => `${key}@demo.test`).join(', ')}`,
    '',
  ].join('\n')
  process.env.DEV_MODE = 'true'
  supervise(fileURLToPath(new URL('./server.ts', import.meta.url)), { execArgv: ['--import=hot-hook/register'] })
  // Giriş bilgisi, sunucunun açılış satırlarının altında kalsın diye kapı dolunca yazılır.
  const wait = setInterval(async () => {
    if (await portIsFree()) return
    clearInterval(wait)
    console.log(login)
  }, 1000)
}
