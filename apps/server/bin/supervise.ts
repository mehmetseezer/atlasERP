/**
 * Gözetmen: sunucuyu alt süreçte çalıştırır ve yalnızca RESTART_EXIT_CODE ile kapanınca yeniden açar (ADR-0005:
 * modül değişikliğinin etkisi yeniden başlatmadadır). Başka kodla kapanan süreç yeniden açılmaz; hata görünür kalır.
 * PM2 kendi gözetmenidir, onun altında kullanılmaz.
 */
import { fork, type ChildProcess } from 'node:child_process'

/** EX_TEMPFAIL: "yeniden dene". */
export const RESTART_EXIT_CODE = 75
const MARK = 'ATLAS_SUPERVISED'

/** Bu süreç kapanınca yeniden açılır mı? */
export const isSupervised = () => process.env[MARK] === '1' || process.env.pm_id !== undefined

export function supervise(script: string, options: { execArgv?: string[] } = {}): void {
  let child: ChildProcess
  let stopping = false
  const start = () => {
    child = fork(script, process.argv.slice(2), {
      env: { ...process.env, [MARK]: '1' },
      execArgv: [...process.execArgv, ...(options.execArgv ?? [])],
    })
    child.once('exit', (code, signal) => {
      if (code === RESTART_EXIT_CODE && !stopping) start()
      else process.exit(code ?? (signal && !stopping ? 1 : 0))
    })
  }
  for (const signal of ['SIGTERM', 'SIGINT'] as const)
    process.on(signal, () => {
      stopping = true
      child.kill(signal)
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
