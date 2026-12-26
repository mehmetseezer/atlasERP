/** Okuma iş parçacığı: kendi salt-okunur SQLite bağlantısını açar, gelen sorguları sırayla çalıştırır (read-thread.ts). */
import { parentPort, workerData } from 'node:worker_threads'
import Database from 'better-sqlite3'
import type { ReadThreadOptions, ReadThreadReply, ReadThreadRequest } from './read-thread.ts'

const { filename, busyTimeoutMs } = workerData as ReadThreadOptions
const db = new Database(filename, { readonly: true, fileMustExist: true })
db.pragma(`busy_timeout = ${Math.trunc(busyTimeoutMs)}`)
db.pragma('foreign_keys = ON')

const reply = (message: ReadThreadReply) => parentPort!.postMessage(message)

parentPort!.on('message', ({ id, sql, bindings }: ReadThreadRequest) => {
  if (sql === null) {
    db.close()
    parentPort!.close()
    return
  }
  try {
    const statement = db.prepare(sql)
    if (statement.reader) reply({ id, rows: statement.all(...bindings) })
    else {
      const { changes, lastInsertRowid } = statement.run(...bindings)
      reply({ id, changes, lastInsertRowid })
    }
  } catch (error) {
    // Hata sınıfı iş parçacığı sınırında kaybolur; sürücü kodu ayrıca taşınır (Dialect.mapError).
    const { message, code } = error as Error & { code?: string }
    reply({ id, error: { message, ...(code ? { code } : {}) } })
  }
})

reply({ id: 0 })
