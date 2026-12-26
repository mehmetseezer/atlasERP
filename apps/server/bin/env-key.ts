/** `npm run env:key`: apps/server/.env dosyasını ve APP_KEY'i hazırlar; var olan anahtarı değiştirmez, değeri yazdırmaz. */
import { ensureAppKey } from '../start/env_file.ts'

const result = ensureAppKey()
if (result.state === 'blocked') {
  console.error(result.reason)
  process.exitCode = 1
} else if (result.state === 'present') {
  console.log(`APP_KEY zaten tanımlı, değiştirilmedi: ${result.path}`)
} else {
  console.log(`APP_KEY üretildi ve yazıldı: ${result.path}`)
  console.log('Daha önce başka bir APP_KEY kullandıysanız onu geri yazın; şifreli alanlar yalnızca eski anahtarla okunur.')
  console.log('Uygulama açıksa yeniden başlatın.')
}
