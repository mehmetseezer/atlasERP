/**
 * Geliştirme girişi. `DEV_MODE=true` önekini npm script'inde yazmak Windows
 * cmd'de çalışmadığı için değişken burada, sunucu yüklenmeden önce kurulur.
 * @adonisjs/vite bu değişkeni görünce Vite dev sunucusunu başlatır. hot-hook yalnızca sunucu sürecine yüklenir.
 */
import { fileURLToPath } from 'node:url'
import { supervise } from './supervise.ts'

process.env.DEV_MODE = 'true'
supervise(fileURLToPath(new URL('./server.ts', import.meta.url)), { execArgv: ['--import=hot-hook/register'] })
