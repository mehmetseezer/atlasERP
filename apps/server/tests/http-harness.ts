/**
 * HTTP uçtan uca test düzeneği: AdonisJS uygulamasını süreç içinde 'test'
 * ortamında açar (gerçek middleware zinciri, gerçek SQLite, gerçek Edge),
 * rastgele bir porta bağlar ve çerez taşıyan basit bir istemci verir.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'

export interface HttpHarness {
  readonly baseUrl: string
  readonly dbFile: string
  client(): CookieClient
  /** Kimlik deposunda kullanıcıyı verilen izinlerle tanımlar (Base gelene kadar). */
  setIdentity(userId: string, permissions: string[]): Promise<void>
  removeIdentity(userId: string): Promise<void>
  routerRoutes(): Promise<Array<{ name?: string; pattern: string }>>
  moduleRoutes(): Promise<Array<{ name: string; method: string; path: string }>>
  publicModuleRoutes(): Promise<string[]>
  recordLoginFailures(account: string, count: number): Promise<void>
  /** Komutu sistem kimliğiyle çalıştırır (Base test verisi). */
  dispatch<T = unknown>(command: string, input: unknown, companyId?: string, asUserId?: string): Promise<T>
  /** Sorguyu sistem kimliğiyle (ya da verilen kullanıcıyla) çalıştırır. */
  query<T = unknown>(query: string, input: unknown, companyId?: string, asUserId?: string): Promise<T>
  /** Bildirim gönderir (asUserId adına; alıcı kendisi olamaz). */
  notify(
    userIds: string[],
    input: { kind: string; title: string; body?: string; link?: string },
    companyId: string,
    asUserId: string
  ): Promise<number>
  /** Bekleyen outbox olaylarını teslim eder. */
  drainOutbox(): Promise<{ delivered: number; retried: number; dead: number }>
  /** Zamanı gelmiş arka plan işlerini çalıştırır; `skipDelay` ertelenmiş denemeleri de öne alır. */
  drainJobs(skipDelay?: boolean): Promise<{ claimed: number; done: number; retried: number; dead: number }>
  /** Zamanlanmış işi saatini beklemeden kuyruğa alır; eklenen iş sayısını döner. */
  runSchedule(name: string): Promise<number>
  /** Yazılmamış bir modülün olayını tüketicilere teslim eder (her tüketicinin sonucu döner). */
  deliverEvent(name: string, payload: unknown, companyId: string, eventId: string): Promise<string[]>
  close(): Promise<void>
}

export async function startHttpApp(options: {
  memberships?: Record<string, string[]>
  env?: Record<string, string>
  installModules?: string[]
}): Promise<HttpHarness> {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-http-'))
  const dbFile = join(dir, 'atlas.db')
  const worker = new Worker(new URL('./support/http_worker.ts', import.meta.url), {
    workerData: { ...options, dbFile },
    env: { ...process.env },
  })
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
  let nextId = 1
  const baseUrl = await new Promise<string>((resolve, reject) => {
    worker.once('error', reject)
    worker.on(
      'message',
      (message: { ready?: boolean; baseUrl?: string; id?: number; result?: unknown; error?: string }) => {
        if (message.ready) return resolve(message.baseUrl!)
        const waiter = pending.get(message.id!)
        if (!waiter) return
        pending.delete(message.id!)
        if (message.error) waiter.reject(new Error(message.error))
        else waiter.resolve(message.result)
      }
    )
  })
  const call = <T>(type: string, ...args: unknown[]) =>
    new Promise<T>((resolve, reject) => {
      const id = nextId++
      pending.set(id, { resolve: resolve as (v: unknown) => void, reject })
      worker.postMessage({ id, type, args })
    })
  return {
    baseUrl,
    dbFile,
    client: () => new CookieClient(baseUrl),
    setIdentity: (userId, permissions) => call('setIdentity', userId, permissions),
    removeIdentity: (userId) => call('removeIdentity', userId),
    routerRoutes: () => call('routerRoutes'),
    moduleRoutes: () => call('moduleRoutes'),
    publicModuleRoutes: () => call('publicModuleRoutes'),
    recordLoginFailures: (account, count) => call('recordLoginFailures', account, count),
    dispatch: <T>(command: string, input: unknown, companyId?: string, asUserId?: string) =>
      call<T>('dispatch', command, input, companyId, asUserId),
    query: <T>(query: string, input: unknown, companyId?: string, asUserId?: string) =>
      call<T>('query', query, input, companyId, asUserId),
    notify: (userIds, input, companyId, asUserId) => call('notify', userIds, input, companyId, asUserId),
    drainOutbox: () => call('drainOutbox'),
    drainJobs: (skipDelay) => call('drainJobs', skipDelay),
    runSchedule: (name) => call('runSchedule', name),
    deliverEvent: (name, payload, companyId, eventId) => call('deliverEvent', name, payload, companyId, eventId),
    close: async () => {
      await call('close')
      await worker.terminate()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

export class CookieClient {
  readonly #baseUrl: string
  readonly cookies = new Map<string, string>()
  csrfToken = ''

  constructor(baseUrl: string) {
    this.#baseUrl = baseUrl
  }

  async request(
    method: string,
    path: string,
    options: { form?: Record<string, string | string[]>; headers?: Record<string, string>; body?: string | FormData } = {}
  ): Promise<{ status: number; headers: Headers; text: string }> {
    const headers: Record<string, string> = { ...options.headers }
    if (this.cookies.size) headers.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ')
    let body: string | FormData | undefined = options.body
    if (options.form) {
      headers['content-type'] = 'application/x-www-form-urlencoded'
      // Dizi değer aynı adla birden çok kez gönderilir (onay kutuları).
      body = new URLSearchParams(Object.entries(options.form).flatMap(([key, value]) => [value].flat().map((v): [string, string] => [key, v]))).toString()
    }
    const response = await fetch(`${this.#baseUrl}${path}`, {
      method,
      headers,
      redirect: 'manual',
      ...(body !== undefined ? { body } : {}),
    })
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(';')
      const index = pair!.indexOf('=')
      const name = pair!.slice(0, index)
      const value = pair!.slice(index + 1)
      if (/Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(cookie)) this.cookies.delete(name)
      else this.cookies.set(name, value)
    }
    const text = await response.text()
    const token = /name="csrf-token" content="([^"]+)"/.exec(text)?.[1]
    if (token) this.csrfToken = token
    return { status: response.status, headers: response.headers, text }
  }

  get(path: string, headers: Record<string, string> = {}) {
    return this.request('GET', path, { headers })
  }

  /** CSRF token'ı ekleyerek multipart form gönderir (dosya yükleme). */
  upload(
    path: string,
    fields: Record<string, string>,
    ...files: Array<{ field: string; name: string; content: string | Uint8Array; type?: string }>
  ) {
    const form = new FormData()
    form.set('_csrf', this.csrfToken)
    for (const [k, v] of Object.entries(fields)) form.set(k, v)
    for (const file of files) form.append(file.field, new Blob([file.content], { type: file.type ?? 'text/csv' }), file.name)
    return this.request('POST', path, { body: form })
  }

  /** CSRF token'ı ekleyerek form gönderir (önce bir GET ile token alınmış olmalı). */
  post(path: string, form: Record<string, string | string[]> = {}, headers: Record<string, string> = {}) {
    return this.request('POST', path, { form: { _csrf: this.csrfToken, ...form }, headers })
  }

  async login(email: string, password: string): Promise<{ status: number; headers: Headers; text: string }> {
    await this.get('/')
    return this.post('/login', { email, password })
  }

  async devLogin(): Promise<void> {
    await this.get('/')
    const response = await this.post('/_dev/login')
    if (response.status !== 303) throw new Error(`dev login başarısız: ${response.status}`)
  }
}

/** Satış faturası kesinleşmek için carinin fatura adresini ister; test carisine ekler ve kimliğini döner. */
export async function withInvoiceAddress(
  harness: Pick<HttpHarness, 'dispatch'>,
  companyId: string,
  partnerId: string
): Promise<string> {
  await harness.dispatch(
    'contacts.save-partner-address.v1',
    { partnerId, type: 'invoice', line1: 'Hauptstraße 1', countryCode: 'DE' },
    companyId
  )
  return partnerId
}
