import { describe, expect, it } from 'vitest'
import { checkPortability } from '../src/index.ts'

describe('checkPortability (PDF 7.3)', () => {
  it('taşınabilir SQL’de ihlal bulmaz; yorum ve metin sabitlerini yok sayar', () => {
    const sql = `-- REAL ve AUTOINCREMENT burada yorum
      CREATE TABLE sales_orders (id TEXT PRIMARY KEY NOT NULL, company_id TEXT NOT NULL, total INTEGER NOT NULL,
        note TEXT NOT NULL DEFAULT 'json(x) GLOB', version INTEGER NOT NULL DEFAULT 1);
      /* PRAGMA foreign_keys */
      INSERT INTO sales_orders (id) VALUES ('a') ON CONFLICT (id) DO NOTHING;`
    expect(checkPortability(sql)).toEqual([])
  })

  it('SQLite’a özgü yapıları satır numarasıyla raporlar', () => {
    const sql = [
      'CREATE TABLE t (id INTEGER PRIMARY KEY AUTOINCREMENT,',
      '  price REAL, qty NUMERIC(10,2), meta TEXT);',
      "SELECT json_extract(meta, '$.a'), meta ->> 'a' FROM t WHERE name GLOB 'a*';",
      'INSERT OR IGNORE INTO t (id) VALUES (1);',
      'CREATE TABLE u (id TEXT PRIMARY KEY) WITHOUT ROWID;',
      'PRAGMA foreign_keys = OFF;',
      "UPDATE t SET meta = datetime('now');",
      "ATTACH DATABASE 'x.db' AS x;",
    ].join('\n')
    const rules = checkPortability(sql).map((i) => `${i.line}:${i.rule}`)
    expect(rules).toEqual([
      '1:no-autoincrement',
      '2:no-float',
      '3:no-json1',
      '3:no-glob',
      '4:no-insert-or',
      '5:no-without-rowid',
      '6:no-pragma',
      '7:no-sqlite-datetime',
      '8:no-attach',
    ])
  })
})
