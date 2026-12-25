import { InfrastructureError } from '@atlas/kernel'
import type { ExecutionContext } from '@atlas/core-kernel'
import { TableGateway, type DataScope, type Row, type SqlValue, type TransactionManager } from '@atlas/core-data'

/**
 * Otomatik tenancy testi (PDF 7.6, 8.13): company kapsamlı her tabloya B
 * şirketi bağlamında bir satır eklenir; A şirketi bağlamında bu satırın
 * okunamadığı, sayılmadığı, güncellenemediği, silinemediği ve kilitlenemediği
 * doğrulanır. Her şey tek bir transaction içinde yapılır ve sonunda geri
 * alınır; veritabanında iz kalmaz.
 */
export interface TenancyTable {
  readonly name: string
  readonly scope: DataScope
}

export interface TenancyCheckOptions {
  readonly tx: TransactionManager
  readonly context: ExecutionContext
  readonly tables: readonly TenancyTable[]
  /** CHECK kısıtı vb. nedeniyle sahte değer uymayan tablolar için satır üretici (company_id hariç). */
  readonly rowFactory?: Readonly<Record<string, (id: string) => Row>>
  readonly companyA?: string
  readonly companyB?: string
}

export interface TenancyTableResult {
  readonly table: string
  readonly leaks: readonly string[]
}

export interface TenancyReport {
  readonly checked: readonly string[]
  readonly leaks: readonly TenancyTableResult[]
}

class Rollback extends Error {}

interface ColumnInfo {
  name: string
  type: string
  notnull: number
  dflt_value: unknown
  pk: number
}

function dummyValue(column: ColumnInfo, id: string): SqlValue {
  const type = column.type.toUpperCase()
  if (column.pk) return id
  if (type.includes('INT')) return 0
  return `tenancy-${column.name}-${id}`
}

export async function checkTenantIsolation(options: TenancyCheckOptions): Promise<TenancyReport> {
  const { tx, context } = options
  const a = options.companyA ?? 'tenancy-co-a'
  const b = options.companyB ?? 'tenancy-co-b'
  const tables = options.tables.filter((t) => t.scope === 'company')
  const leaks: TenancyTableResult[] = []
  const root = context.current() ? context.fork.bind(context) : context.run.bind(context)

  try {
    await root({ companyId: b }, () =>
      tx.transaction(async (uow) => {
        // FK'ler commit anında denetlenir; transaction hep geri alındığı için sahte satırlar kalıcı olmaz.
        await uow.connection.run('PRAGMA defer_foreign_keys = ON')
        // Sahte değerler CHECK kısıtlarına uymaz; burada sınanan kısıt değil şirket yalıtımıdır.
        await uow.connection.run('PRAGMA ignore_check_constraints = ON')
        try {
        for (const table of tables) {
          const gateway = new TableGateway({ table: table.name, scope: 'company', tx, context })
          const columns = await uow.connection.all<ColumnInfo>(`SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_info(?)`, [table.name])
          if (columns.length === 0) throw new InfrastructureError(`tenancy: "${table.name}" tablosu yok`)
          const pk = columns.find((c) => c.pk === 1)?.name ?? 'id'
          const id = `tenancy-${table.name}`
          const row: Row = options.rowFactory?.[table.name]?.(id) ?? {}
          if (!options.rowFactory?.[table.name]) {
            for (const c of columns) {
              if (c.name === 'company_id') continue
              if (c.pk || (c.notnull && c.dflt_value === null)) row[c.name] = dummyValue(c, id)
            }
          }
          // Şirket başına tek satırlı tabloda (ayarlar) anahtar company_id'dir; onu geçit kendisi süzer.
          const single = pk === 'company_id'
          const other = columns.find((c) => !c.pk && c.name !== 'company_id' && c.name !== 'version')?.name
          const key: Row = single ? (other ? { [other]: row[other] ?? null } : {}) : { [pk]: row[pk] ?? id }
          await context.fork({ companyId: b }, () => gateway.insert(row))
          const found: string[] = []
          await context.fork({ companyId: a }, async () => {
            if (await gateway.findOne(key)) found.push('findOne')
            if ((await gateway.find()).some((r) => single || r[pk] === key[pk])) found.push('find')
            if ((await gateway.count(key)) > 0) found.push('count')
            if (await gateway.lockForUpdate(key)) found.push('lockForUpdate')
            if (other && (await gateway.update(key, { [other]: row[other] ?? null } as Row)) > 0) found.push('update')
            if ((await gateway.delete(key)) > 0) found.push('delete')
          })
          // B kendi satırını görmeli; aksi halde test anlamsızdır
          const visibleToB = await context.fork({ companyId: b }, () => gateway.findOne(key))
          if (!visibleToB) found.push('B kendi satırını göremiyor')
          if (found.length > 0) leaks.push({ table: table.name, leaks: found })
        }
        } finally {
          await uow.connection.run('PRAGMA ignore_check_constraints = OFF')
        }
        throw new Rollback()
      })
    )
  } catch (error) {
    if (!(error instanceof Rollback)) throw error
  }
  return { checked: tables.map((t) => t.name), leaks }
}
