import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ExecutionContext, UlidGenerator } from '@atlas/core-kernel'
import { SqliteDatabaseManager, TransactionManager, ensureCoreSchema } from '../src/index.ts'

export async function createTestDatabase(
  options: { readers?: number; writeLockTimeoutMs?: number; slowTransactionMs?: number } = {}
) {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-data-'))
  const db = new SqliteDatabaseManager({
    filename: join(dir, 'atlas.db'),
    readers: options.readers ?? 2,
    ...(options.writeLockTimeoutMs !== undefined ? { writeLockTimeoutMs: options.writeLockTimeoutMs } : {}),
  })
  await db.open()
  await ensureCoreSchema(db, () => new Date())
  const context = new ExecutionContext()
  const ids = new UlidGenerator()
  const slow: Array<{ uowId: string; heldMs: number; committed: boolean }> = []
  const tx = new TransactionManager({
    database: db,
    context,
    ids,
    slowTransactionMs: options.slowTransactionMs ?? 0,
    onSlowTransaction: (info) => slow.push(info),
  })
  return {
    db,
    context,
    ids,
    tx,
    slow,
    cleanup: async () => {
      await db.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}
