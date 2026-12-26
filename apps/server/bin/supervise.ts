/**
 * Gözetmen: sunucuyu alt süreçte çalıştırır ve yalnızca RESTART_EXIT_CODE ile kapanınca yeniden açar (ADR-0005:
 * modül değişikliğinin etkisi yeniden başlatmadadır). Başka kodla kapanan süreç yeniden açılmaz; hata görünür kalır.
 * PM2 kendi gözetmenidir, onun altında kullanılmaz.
 *
 * `companion` (worker) sunucu hazır olunca açılır: şema ve modül hazırlığını tek süreç yapar. Sunucuyla birlikte kapanır ve
 * yeniden açılır; kendi başına düşerse artan aralıklarla yeniden denenir, çünkü web istekleri onsuz da yanıtlanabilir.
 */
import { fork, type ChildProcess } from 'node:child_process'

/** EX_TEMPFAIL: "yeniden dene". */
export const RESTART_EXIT_CODE = 75
/** Sunucu dinlemeye başlayınca gözetmene gönderilir. */
export const READY_MESSAGE = 'ready'
const MARK = 'ATLAS_SUPERVISED'
const RETRY_MIN_MS = 1000
const RETRY_MAX_MS = 60_000
/** Bu kadar ayakta kalan worker düşerse bekleme süresi baştan başlar. */
const STABLE_MS = 60_000
/** Süresinde kapanmayan worker zorla kapatılır (kernel kapanış süresinden uzun). */
const KILL_MS = 30_000

/** Bu süreç kapanınca yeniden açılır mı? */
export const isSupervised = () => process.env[MARK] === '1' || process.env.pm_id !== undefined

export function supervise(script: string, options: { execArgv?: string[]; companion?: string } = {}): void {
  let server: ChildProcess
  let worker: ChildProcess | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  let retryMs = RETRY_MIN_MS
  let stopping = false
  const open = (path: string, args: string[]) =>
    fork(path, args, {
      env: { ...process.env, [MARK]: '1' },
      execArgv: [...process.execArgv, ...(options.execArgv ?? [])],
    })

  const startWorker = () => {
    if (!options.companion || worker || stopping) return
    const child = open(options.companion, [])
    const startedAt = Date.now()
    worker = child
    child.once('exit', (code) => {
      if (worker !== child) return
      worker = undefined
      if (stopping) return
      if (code === RESTART_EXIT_CODE || Date.now() - startedAt > STABLE_MS) retryMs = RETRY_MIN_MS
      if (code !== RESTART_EXIT_CODE) console.error(`worker kapandı (kod ${code}); ${retryMs / 1000} sn sonra yeniden açılacak`)
      retry = setTimeout(startWorker, retryMs)
      retryMs = Math.min(RETRY_MAX_MS, retryMs * 2)
    })
  }
  const stopWorker = async () => {
    clearTimeout(retry)
    const child = worker
    worker = undefined
    if (!child || child.exitCode !== null || child.signalCode !== null) return
    const kill = setTimeout(() => child.kill('SIGKILL'), KILL_MS)
    const exited = new Promise((resolve) => child.once('exit', resolve))
    // Kanalın kapanması da worker'ı düzenli kapatır (stopWithSupervisor); Windows'ta SIGTERM süreci hemen öldürür.
    if (child.connected) child.disconnect()
    else child.kill('SIGTERM')
    await exited
    clearTimeout(kill)
  }

  const start = () => {
    const child = open(script, process.argv.slice(2))
    server = child
    child.on('message', (message) => {
      if (message === READY_MESSAGE) startWorker()
    })
    child.once('exit', async (code, signal) => {
      await stopWorker()
      if (code === RESTART_EXIT_CODE && !stopping) start()
      else process.exit(code ?? (signal && !stopping ? 1 : 0))
    })
  }
  for (const signal of ['SIGTERM', 'SIGINT'] as const)
    process.on(signal, () => {
      stopping = true
      server.kill(signal)
    })
  start()
}

/** Gözetmen beklenmedik biçimde ölürse alt süreç portu tutarak ortada kalmaz. */
export function stopWithSupervisor(stop: () => unknown): void {
  if (process.env[MARK] !== '1') return
  process.once('disconnect', () => void stop())
  // Dinleyici kanalı açık tutar; bırakılmazsa düzenli kapanan süreç hiç sonlanmaz.
  process.channel?.unref()
}
