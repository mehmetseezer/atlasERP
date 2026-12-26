/**
 * 'console' runtime profili (PDF 3.2): Foundation + DB + Module Runtime; HTTP,
 * worker ve scheduler başlamaz. Tam `atlas` CLI'ı Aşama 7'dedir (Bölüm 9);
 * burada yalnızca modül yaşam döngüsü komutları vardır.
 *
 *   node apps/server/bin/console.ts modules:status
 *   node apps/server/bin/console.ts modules:install <id> [--enable]
 *   node apps/server/bin/console.ts modules:enable|disable|uninstall|upgrade <id>
 *   node apps/server/bin/console.ts outbox:status
 *   node apps/server/bin/console.ts outbox:dead-letter [<olay-id> --reason "..."]
 *   node apps/server/bin/console.ts outbox:retry <olay-id>
 *   node apps/server/bin/console.ts outbox:purge      (saklama süresi dolan done olaylar ve inbox kayıtları)
 *   node apps/server/bin/console.ts audit:verify      (audit hash zincirinin bütünlüğü)
 *   node apps/server/bin/console.ts key:generate [id]  (yeni alan şifreleme anahtarı; ATLAS_FIELD_KEYS başına eklenir)
 *   node apps/server/bin/console.ts key:rotate        (sırları etkin anahtarla yeniden şifreler)
 *   node apps/server/bin/console.ts secret:set <ad> [--company <id>]  (değer sorulur)
 *   node apps/server/bin/console.ts secret:list       (değerleri göstermeden)
 *   node apps/server/bin/console.ts param:list        (tarihli parametreler ve bugünkü değerleri)
 *   node apps/server/bin/console.ts param:set <anahtar> --from YYYY-AA-GG --value <json> [--company <id>]
 *   node apps/server/bin/console.ts queue:status      (bekleyen, işlenen, tamamlanan ve dead işler)
 *   node apps/server/bin/console.ts queue:retry <id>  (dead işi yeniden kuyruğa alır)
 *   node apps/server/bin/console.ts queue:run         (bekleyen işleri bir kez çalıştırır)
 *   node apps/server/bin/console.ts schedule:list     (zamanlanmış işler ve sonraki çalışma)
 *   node apps/server/bin/console.ts schedule:run [ad] (vakti gelenleri ya da verilen zamanlamayı kuyruğa alır)
 *   node apps/server/bin/console.ts setup --company-code ACME --company-name "Acme A.Ş." [--tax-number <vkn>] --admin-name "Ad Soyad" --admin-email <e-posta>
 *                                     (ilk kurulum: base modülünü kurar, ilk şirketi ve yöneticiyi oluşturur; parola sorulur)
 *   node apps/server/bin/console.ts user:password <e-posta> [--must-change]  (parola sorulur)
 *   node apps/server/bin/console.ts token:create <e-posta> --company <id> --name "Entegrasyon" --abilities sales.order.read,sales.order.create [--days 90]
 *                                     (PDF 8.5 API token; değer yalnızca bir kez yazdırılır)
 *   node apps/server/bin/console.ts token:list [<e-posta>]   (değerleri göstermeden)
 *   node apps/server/bin/console.ts token:revoke <token-id>
 *   node apps/server/bin/console.ts ops:health        (ayrıntılı sağlık + metrikler)
 *   node apps/server/bin/console.ts db:backup         (veritabanı ve yüklenen dosyaların tam yedeği)
 *   node apps/server/bin/console.ts db:restore <yedek>   (yedek dizini ya da .db; uygulama durmuşken, önce güvenlik yedeği alır)
 *
 * Gizli değerler terminalde gizli girilir (parolalar iki kez sorulur); borudan da verilebilir:
 *   echo <değer> | node apps/server/bin/console.ts secret:set <ad>
 *
 * outbox:* komutları PDF 6.4 ve 9'daki operatör araçlarının ilk hâlidir.
 */
import { SYSTEM_PRINCIPAL, describeError } from '@atlas/kernel'
import { MessagingTokens } from '@atlas/core-messaging'
import { SecurityTokens, generateFieldKey } from '@atlas/core-security'
import { ServicesTokens, restoreBackup } from '@atlas/core-services'
import { resolve } from 'node:path'
import { createApplication } from '../start/kernel.ts'
import { loadEnv } from '../start/load_env.ts'
import { readSecret } from './secret-input.ts'

const [command = 'modules:status', id, ...flags] = process.argv.slice(2)
await loadEnv()
let app = createApplication({ profile: 'console' })

// Geri yükleme veritabanı açılmadan yapılır: kernel boot edilmez.
if (command === 'db:restore') {
  try {
    if (!id) throw new Error('db:restore bir yedek dizini ya da dosyası bekler')
    const result = restoreBackup({
      source: resolve(id),
      storageDir: app.paths.storage,
      targetFile: app.paths.database,
      safetyBackupDir: app.paths.backups,
      now: app.context.now(),
    })
    console.log(`geri yüklendi: ${result.restoredFrom} → ${app.paths.database}`)
    if (result.files) console.log(`geri yüklenen dosya: ${result.files}`)
    if (result.safetyBackup) console.log(`önceki veritabanının yedeği: ${result.safetyBackup}`)
  } catch (error) {
    console.error(`hata: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = describeError(error).exitCode
  }
  process.exit()
}

try {
  await app.kernel.boot()
  let modules = app.modules()
  const flag = (name: string) => {
    const i = flags.indexOf(name)
    return i >= 0 ? flags[i + 1] : undefined
  }
  const asSystem = <T>(fn: () => Promise<T>) => app.context.run({ principal: SYSTEM_PRINCIPAL }, fn)
  const requireId = () => {
    if (!id) throw new Error(`${command} bir kimlik bekler`)
    return id
  }
  switch (command) {
    case 'modules:status':
      console.table(
        modules.status().map((s) => ({
          modül: s.id,
          sürüm: s.version ?? '-',
          kurulum: s.installState,
          runtime: s.state,
          neden: s.failure ? `${s.failure.phase}: ${s.failure.reason}` : '',
        }))
      )
      console.log(`sağlık: ${modules.health()}`)
      break
    case 'modules:install': {
      const applied = await modules.install(requireId())
      console.log(`${id} kuruldu; migration: ${applied.join(', ') || '(yok)'}`)
      if (flags.includes('--enable')) {
        await modules.enable(requireId())
        console.log(`${id} etkinleştirildi (etkisi yeniden başlatmada)`)
      }
      break
    }
    case 'modules:enable':
      await modules.enable(requireId())
      console.log(`${id} etkinleştirildi (etkisi yeniden başlatmada)`)
      break
    case 'modules:disable':
      await modules.disable(requireId())
      console.log(`${id} devre dışı (etkisi yeniden başlatmada)`)
      break
    case 'modules:uninstall':
      await modules.uninstall(requireId())
      console.log(`${id} kaldırıldı (veri korundu)`)
      break
    case 'modules:upgrade': {
      const applied = await modules.upgrade(requireId())
      console.log(`${id} güncellendi; migration: ${applied.join(', ') || '(yok)'}`)
      break
    }
    case 'ops:health': {
      const report = await app.health.run()
      console.log(JSON.stringify(report, null, 2))
      console.log(app.metrics.toPrometheus())
      if (report.status === 'failed') process.exitCode = 1
      break
    }
    case 'outbox:status': {
      const outbox = app.container.resolve(MessagingTokens.Outbox)
      const summary = await outbox.status(app.context.now())
      console.table([summary])
      break
    }
    case 'outbox:dead-letter': {
      const outbox = app.container.resolve(MessagingTokens.Outbox)
      if (id) {
        const reasonIndex = flags.indexOf('--reason')
        const reason = reasonIndex >= 0 ? (flags[reasonIndex + 1] ?? 'operatör') : 'operatör'
        if (!(await outbox.deadLetter(id, app.context.now(), reason)))
          throw new Error(`${id}: bekleyen olay bulunamadı`)
        console.log(`${id} dead-letter’a taşındı`)
      } else {
        console.table(
          (await outbox.list('dead')).map((r) => ({
            id: r.id,
            olay: r.name,
            aggregate: r.aggregateId,
            deneme: r.attempts,
            hata: r.lastError,
          }))
        )
      }
      break
    }
    case 'outbox:retry': {
      const outbox = app.container.resolve(MessagingTokens.Outbox)
      if (!(await outbox.retry(requireId(), app.context.now()))) throw new Error(`${id}: dead/pending olay bulunamadı`)
      console.log(`${id} yeniden kuyruğa alındı (worker teslim edecek)`)
      break
    }
    case 'db:backup': {
      const backup = await app.container.resolve(ServicesTokens.Backups).create('manual')
      console.log(`yedek: ${backup.path} (${backup.files} dosya)`)
      if (backup.missing.length) {
        console.error(`depoda bulunamayan dosyalar: ${backup.missing.join(', ')}`)
        process.exitCode = 1
      }
      break
    }
    case 'outbox:purge': {
      const result = await app.dispatcher().purge()
      console.log(
        `silinen: ${result.outbox} outbox olayı, ${result.inbox} inbox kaydı, ${result.idempotency} tekrar koruması kaydı`
      )
      break
    }
    case 'key:generate': {
      console.log(generateFieldKey(id ?? `k${app.context.now().toISOString().slice(0, 10).replace(/-/g, '')}`))
      console.log(
        'Bu değeri ATLAS_FIELD_KEYS listesinin başına ekleyin; eski anahtarları silmeden key:rotate çalıştırın.'
      )
      break
    }
    case 'key:rotate': {
      const n = await app.container.resolve(SecurityTokens.Secrets).rotate()
      console.log(`yeniden şifrelenen sır: ${n}`)
      break
    }
    case 'secret:set': {
      const companyIndex = flags.indexOf('--company')
      const company = companyIndex >= 0 ? flags[companyIndex + 1] : ''
      const value = await readSecret('Değer')
      await app.context.run({}, () => app.container.resolve(SecurityTokens.Secrets).set(requireId(), value, company))
      console.log(`sır kaydedildi: ${requireId()} (${company || 'platform geneli'})`)
      break
    }
    case 'secret:list': {
      const rows = await app.container.resolve(SecurityTokens.Secrets).list()
      if (!rows.length) console.log('kayıtlı sır yok')
      else
        console.table(
          rows.map((r) => ({
            ad: r.name,
            şirket: r.companyId || '-',
            güncellendi: r.updatedAt,
          }))
        )
      break
    }
    case 'param:list': {
      const store = app.container.resolve(ServicesTokens.Parameters)
      const rows = []
      for (const d of store.definitions())
        rows.push({
          anahtar: d.key,
          tür: d.type,
          ad: d.label,
          bugün: JSON.stringify(await app.context.run({}, () => store.get(d.key))),
        })
      if (!rows.length) console.log('tanımlı parametre yok')
      else console.table(rows)
      break
    }
    case 'param:set': {
      const from = flag('--from')
      const raw = flag('--value')
      if (!from || raw === undefined) throw new Error('param:set --from YYYY-AA-GG --value <json> bekler')
      await app.context.run({}, () =>
        app.container.resolve(ServicesTokens.Parameters).set(requireId(), from, JSON.parse(raw) as unknown, {
          companyId: flag('--company') ?? '',
        })
      )
      console.log(`parametre kaydedildi: ${requireId()} ${from} itibarıyla`)
      break
    }
    case 'queue:status': {
      const queue = app.container.resolve(ServicesTokens.Jobs)
      console.table(await queue.status())
      const dead = await queue.list('dead', 20)
      if (dead.length)
        console.table(
          dead.map((j) => ({
            id: j.id,
            iş: j.name,
            şirket: j.companyId ?? '-',
            deneme: j.attempts,
            hata: j.lastError,
          }))
        )
      break
    }
    case 'queue:retry': {
      const ok = await app.container.resolve(ServicesTokens.Jobs).retry(requireId(), app.context.now())
      console.log(ok ? 'iş yeniden kuyruğa alındı' : 'dead durumunda böyle bir iş yok')
      if (!ok) process.exitCode = 1
      break
    }
    case 'queue:run': {
      const r = await app.container.resolve(ServicesTokens.JobWorker).drain()
      console.log(`çalışan: ${r.claimed}, tamamlanan: ${r.done}, yeniden denenecek: ${r.retried}, dead: ${r.dead}`)
      break
    }
    case 'schedule:list': {
      const rows = await app.container.resolve(ServicesTokens.Scheduler).list()
      if (!rows.length) console.log('zamanlanmış iş yok')
      else
        console.table(
          rows.map((s) => ({
            ad: s.name,
            cron: s.cron,
            şirket_bazlı: s.perCompany,
            son: s.lastRunAt ?? '-',
            sonraki: s.nextRunAt ?? '-',
          }))
        )
      break
    }
    case 'schedule:run': {
      const n = await app.container.resolve(ServicesTokens.Scheduler).runDue(id ? { force: id } : {})
      console.log(`kuyruğa alınan iş: ${n}`)
      break
    }
    case 'setup': {
      // setup komutu 'id' konumunu kullanmaz: bayraklar argv'nin tamamından okunur.
      if (id) flags.unshift(id)
      const companyCode = flag('--company-code')
      const companyName = flag('--company-name')
      const adminName = flag('--admin-name')
      const adminEmail = flag('--admin-email')
      if (!companyCode || !companyName || !adminName || !adminEmail) {
        throw new Error('setup --company-code --company-name --admin-name --admin-email bekler')
      }
      if (!modules.isAvailable('base')) {
        const state = modules.status().find((s) => s.id === 'base')?.installState
        if (!state || state === 'NOT_INSTALLED' || state === 'UNINSTALLED') await modules.install('base')
        await modules.enable('base')
        console.log('base modülü kuruldu ve etkinleştirildi')
        await app.kernel.shutdown()
        app = createApplication({ profile: 'console' })
        await app.kernel.boot()
        modules = app.modules()
        if (!modules.isAvailable('base')) throw new Error('base modülü yüklenemedi; modules:status ile nedenine bakın')
      }
      const taxNumber = flag('--tax-number')
      const password = await readSecret('Yönetici parolası', { confirm: true })
      const { SetupInstallation } = await import('@atlas/addon-base/contracts')
      const result = await asSystem(() =>
        app.bus().dispatch(SetupInstallation, {
          company: {
            code: companyCode,
            legalName: companyName,
            ...(taxNumber ? { taxNumber } : {}),
          },
          admin: { name: adminName, email: adminEmail, password },
        })
      )
      console.log(`kurulum tamam: şirket ${companyCode} (${result.companyId}), yönetici ${adminEmail}`)
      break
    }
    case 'user:password': {
      const email = requireId()
      if (!modules.isAvailable('base')) throw new Error(baseUnavailableReason(modules))
      const user = await app.container.resolve(SecurityTokens.IdentityBridge).findUserByEmail(email)
      if (!user) throw new Error(`kullanıcı bulunamadı: ${email}`)
      const password = await readSecret('Yeni parola', { confirm: true })
      await asSystem(() =>
        app.container.resolve(SecurityTokens.Credentials).setPassword(user.id, password, {
          mustChange: flags.includes('--must-change'),
          email: user.email,
        })
      )
      await app.container.resolve(SecurityTokens.Sessions).destroyByUser(user.id)
      console.log(`parola güncellendi, açık oturumlar kapatıldı: ${email}`)
      break
    }
    case 'token:create': {
      if (!modules.isAvailable('base')) throw new Error(baseUnavailableReason(modules))
      const user = await app.container.resolve(SecurityTokens.IdentityBridge).findUserByEmail(requireId())
      if (!user?.isActive) throw new Error(`etkin kullanıcı bulunamadı: ${requireId()}`)
      const company = flag('--company')
      if (!company) throw new Error('token:create --company <şirket-id> bekler')
      if (!(await app.container.resolve(SecurityTokens.Memberships).isMember(user.id, company)))
        throw new Error(`kullanıcı bu şirketin üyesi değil: ${company}`)
      const days = flag('--days')
      const { token, info } = await asSystem(() =>
        app.container.resolve(SecurityTokens.ApiTokens).issue({
          userId: user.id,
          companyId: company,
          name: flag('--name') ?? 'console',
          abilities: (flag('--abilities') ?? '')
            .split(',')
            .map((a) => a.trim())
            .filter(Boolean),
          ...(days ? { expiresInDays: Number(days) } : {}),
        })
      )
      console.log(`token üretildi: ${info.id} (${info.abilities.length} kapsam, son kullanma ${info.expiresAt})`)
      console.log('değer yalnızca şimdi gösteriliyor:')
      console.log(token)
      break
    }
    case 'token:list': {
      const user = id ? await app.container.resolve(SecurityTokens.IdentityBridge).findUserByEmail(id) : undefined
      if (id && !user) throw new Error(`kullanıcı bulunamadı: ${id}`)
      const rows = await app.container.resolve(SecurityTokens.ApiTokens).list(user ? { userId: user.id } : {})
      if (!rows.length) console.log('token yok')
      else
        console.table(
          rows.map((t) => ({
            'id': t.id,
            'ad': t.name,
            'önek': t.prefix,
            'kullanıcı': t.userId,
            'şirket': t.companyId,
            'kapsam': t.abilities.length,
            'son kullanma': t.expiresAt,
            'son kullanım': t.lastUsedAt ?? '-',
            'durum': t.revokedAt ? 'iptal' : t.expiresAt <= new Date().toISOString() ? 'süresi doldu' : 'etkin',
          }))
        )
      break
    }
    case 'token:revoke': {
      await asSystem(() => app.container.resolve(SecurityTokens.ApiTokens).revoke(requireId()))
      console.log(`token iptal edildi: ${requireId()}`)
      break
    }
    case 'audit:verify': {
      const result = await app.container.resolve(SecurityTokens.Audit).verify()
      if (result.brokenAt === null) console.log(`audit zinciri sağlam: ${result.checked} kayıt`)
      else {
        console.error(`audit zinciri bozuk: seq ${result.brokenAt} (öncesinde ${result.checked} kayıt sağlam)`)
        process.exitCode = 1
      }
      break
    }
    default:
      throw new Error(`bilinmeyen komut: ${command}`)
  }
} catch (error) {
  const described = describeError(error)
  console.error(`hata: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = described.exitCode
} finally {
  await app.kernel.shutdown()
}

/** base açılamadığında nedenini ve çalıştırılacak komutu söyler. */
function baseUnavailableReason(modules: {
  status(): Array<{ id: string; installState: string; failure?: { reason: string } }>
}): string {
  const base = modules.status().find((m) => m.id === 'base')
  if (!base || base.installState === 'NOT_INSTALLED')
    return 'base modülü kurulu değil; önce "setup" komutunu çalıştırın.'
  const reason = base.failure?.reason ?? ''
  if (reason.includes('bekleyen migration')) {
    return `base modülünün veritabanı güncellemesi bekliyor (${reason}).\n  Çalıştırın: node apps/server/bin/console.ts modules:upgrade base`
  }
  return `base modülü açılamadı${reason ? `: ${reason}` : ` (kurulum durumu: ${base.installState})`}`
}
