/** Formlar Turbo ile gönderilir (PDF 14.2, ADR-0061); kapatmak istisnadır ve burada gerekçesiyle durur. */
import { globSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))

const FULL_LOAD: Record<string, string> = {
  'addons/payroll/resources/views/reports/index.edge': 'banka dosyası indirir',
  'apps/server/resources/views/pages/home.edge': 'oturum açılır',
  'apps/server/resources/views/pages/password_forgot.edge': 'oturum dışı sayfa',
  'apps/server/resources/views/pages/password_reset.edge': 'oturum dışı sayfa',
  'apps/server/resources/views/pages/account/password.edge': 'oturum kapanır',
  'apps/server/resources/views/pages/account/settings.edge': 'tarayıcı metinleri yeni dilde yüklenir',
  'apps/server/resources/views/pages/builder/module.edge': 'geliştirme sunucusu yeniden başlar',
  'apps/server/resources/views/partials/guest_locale.edge': 'tarayıcı metinleri yeni dilde yüklenir',
}

describe('Turbo formları', () => {
  it('yalnızca gerekçesi yazılı formlarda Turbo kapalıdır; Modül Oluşturucu kapalı form üretmez', () => {
    const files = globSync(['addons/*/resources/views/**/*.edge', 'apps/server/resources/views/**/*.edge', 'packages/ui/views/**/*.edge', 'packages/cli/templates/**/*.ts'], { cwd: ROOT })
    expect(files.length).toBeGreaterThan(300)
    const off = files.map((file) => file.replaceAll('\\', '/')).filter((file) =>
      readFileSync(`${ROOT}${file}`, 'utf8')
        .split('\n')
        .some((line) => line.includes('<form') && line.includes('data-turbo="false"'))
    )
    expect(off.sort()).toEqual(Object.keys(FULL_LOAD).sort())
  })
})
