/**
 * Tarayıcı testlerinin tarayıcısı.
 * Bilgisayardaki Chrome ya da Edge kullanılır; ikisi de yoksa testler atlanır (CI'da atlanmaz, hata verir).
 * Başka bir Chromium için ATLAS_TEST_BROWSER çalıştırılabilir dosyanın yolunu alır.
 */
import { chromium, type Browser } from 'playwright-core'

export async function launch(): Promise<Browser | undefined> {
  const executablePath = process.env.ATLAS_TEST_BROWSER
  if (executablePath) return chromium.launch({ executablePath })
  for (const channel of ['chrome', 'msedge']) {
    const browser = await chromium.launch({ channel }).catch(() => undefined)
    if (browser) return browser
  }
  if (process.env.CI) throw new Error('Tarayıcı testi için Chrome bulunamadı.')
  return undefined
}
