import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ExecutionContext, UlidGenerator } from '@atlas/core-kernel'
import { SqliteDatabaseManager, TransactionManager, ensureCoreSchema } from '../src/index.ts'

export async function createTestDatabase(options: { readers?: number } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-data-'))
  const db = new SqliteDatabaseManager({ filename: join(dir, 'atlas.db'), readers: options.readers ?? 2 })
  await db.open()
  await ensureCoreSchema(db, () => new Date())
  const context = new ExecutionContext()
  const ids = new UlidGenerator()
  const tx = new TransactionManager({ database: db, context, ids })
  return {
    db,
    context,
    ids,
    tx,
    cleanup: async () => {
      await db.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}
