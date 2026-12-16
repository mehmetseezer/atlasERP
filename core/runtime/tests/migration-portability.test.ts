import { afterEach, describe, expect, it } from 'vitest'
import { createWorkspace, manifestFor } from './fixtures.ts'

let ws: Awaited<ReturnType<typeof createWorkspace>> | undefined
afterEach(async () => {
  await ws?.cleanup()
  ws = undefined
})

describe('Migration taşınabilirlik kuralı (PDF 7.3)', () => {
  it('SQLite’a özgü migration içeren modül doğrulamada reddedilir ve kurulamaz', async () => {
    ws = await createWorkspace()
    ws.addModule({
      id: 'sales',
      manifest: manifestFor('sales', { capabilities: ['migrations'], data: { tablePrefix: 'sales_', tables: [] } }),
      migrations: { '0001_orders.sql': 'CREATE TABLE sales_orders (id INTEGER PRIMARY KEY AUTOINCREMENT, total REAL);' },
    })
    const { runtime } = ws.createRuntime()
    await expect(runtime.install('sales')).rejects.toThrow(/taşınabilirlik ihlali.*no-autoincrement.*no-float/)
    expect(await ws.db.reader().all("SELECT name FROM sqlite_master WHERE name = 'sales_orders'")).toEqual([])
  })
})
