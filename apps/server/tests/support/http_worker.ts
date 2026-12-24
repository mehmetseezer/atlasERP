/**
 * HTTP uygulamasını ayrı bir worker thread'de, Node'un yerel modül
 * yükleyicisiyle açar (üretimdeki gibi). Test süreci bu worker ile mesajla
 * konuşur: kimlik deposunu değiştirir, route listelerini okur.
 *
 * Neden worker: test çalıştırıcısının modül yükleyicisi workspace paketlerinin
 * ikinci bir kopyasını oluşturur; AdonisJS ise config/preload dosyalarını
 * yerel import ile yükler. Aynı süreçte iki kopya olursa Token kimlikleri
 * eşleşmez.
 */
import { parentPort, workerData } from 'node:worker_threads'
import { InMemoryIdentityStore, InMemoryMembershipStore } from '@atlas/core-security'
import { bootHttpApp } from './boot_http.ts'

interface Data {
  dbFile: string
  env?: Record<string, string>
  installModules?: string[]
  /** Verilmezse kimlik Base modülünden gelir (bellek içi depolar bağlanmaz). */
  memberships?: Record<string, string[]>
}

const data = workerData as Data
const identities = new InMemoryIdentityStore()
const memberships = new InMemoryMembershipStore()
for (const [user, companies] of Object.entries(data.memberships ?? {})) memberships.grant(user, ...companies)

const { memberships: grants, ...rest } = data
const booted = await bootHttpApp({ ...rest, ...(grants ? { identities, memberships } : {}) })

parentPort!.on('message', async (message: { id: number; type: string; args?: unknown[] }) => {
  try {
    let result: unknown
    switch (message.type) {
      case 'setIdentity': {
        const [userId, permissions] = message.args as [string, string[]]
        identities.add(userId, { permissions })
        break
      }
      case 'removeIdentity':
        identities.remove((message.args as [string])[0])
        break
      case 'routerRoutes':
        result = booted.routerRoutes()
        break
      case 'moduleRoutes':
        result = booted.moduleRoutes()
        break
      case 'publicModuleRoutes':
        result = booted.publicModuleRoutes()
        break
      case 'recordLoginFailures': {
        const [account, count] = message.args as [string, number]
        booted.recordLoginFailures(account, count)
        break
      }
      case 'dispatch': {
        const [name, input, companyId, userId] = message.args as [
          string,
          unknown,
          string | undefined,
          string | undefined,
        ]
        result = await booted.dispatchAsSystem(name, input, companyId, userId)
        break
      }
      case 'query': {
        const [name, input, companyId, userId] = message.args as [
          string,
          unknown,
          string | undefined,
          string | undefined,
        ]
        result = await booted.queryAsSystem(name, input, companyId, userId)
        break
      }
      case 'notify': {
        const [userIds, input, companyId, asUserId] = message.args as [
          string[],
          { kind: string; title: string },
          string,
          string,
        ]
        result = await booted.notify(userIds, input, companyId, asUserId)
        break
      }
      case 'drainOutbox':
        result = await booted.drainOutbox()
        break
      case 'drainJobs':
        result = await booted.drainJobs((message.args as [boolean | undefined])[0])
        break
      case 'runSchedule':
        result = await booted.runSchedule((message.args as [string])[0])
        break
      case 'deliverEvent': {
        const [name, payload, companyId, eventId] = message.args as [string, unknown, string, string]
        result = await booted.deliverEvent(name, payload, companyId, eventId)
        break
      }
      case 'close':
        await booted.close()
        break
      default:
        throw new Error(`bilinmeyen mesaj: ${message.type}`)
    }
    parentPort!.postMessage({ id: message.id, result })
  } catch (error) {
    parentPort!.postMessage({ id: message.id, error: (error as Error).stack ?? String(error) })
  }
})

parentPort!.postMessage({ ready: true, baseUrl: booted.baseUrl })
