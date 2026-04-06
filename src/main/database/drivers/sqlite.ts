import type BetterSqlite3 from 'better-sqlite3'
import type { DriverAdapter } from '../driver-adapter'
import type {
  DatabaseConfig,
  SchemaInfo,
  TableInfo,
  ColumnInfo,
  IndexInfo,
  ConstraintInfo,
  QueryResult,
  ColumnMeta,
} from '../../../shared/database-types'

let sqliteModule: typeof import('better-sqlite3') | null = null

async function getSQLite(): Promise<typeof import('better-sqlite3')> {
  if (!sqliteModule) {
    sqliteModule = (await import('better-sqlite3')).default as any
  }
  return sqliteModule!
}

// Sanitize identifiers for SQLite PRAGMA (which doesn't support parameterized queries).
// Double quotes inside the name are escaped by doubling them.
function quoteIdent(name: string): string {
  return '"' + name.replace(/"/g, '""') + '"'
}

export class SQLiteDriver implements DriverAdapter {
  private db: BetterSqlite3.Database | null = null
  private queryCounter = 0
  private dbPath: string = ''

  async connect(config: DatabaseConfig, _password?: string): Promise<{ serverVersion: string; latencyMs: number }> {
    if (this.db) {
      try { this.db.close() } catch { /* already closed */ }
      this.db = null
    }

    const Database = await getSQLite()
    const start = Date.now()

    const filePath = config.filePath
    if (!filePath) throw new Error('SQLite requires a file path')

    this.dbPath = filePath
    this.db = new (Database as any)(filePath, {
      timeout: (config.connectionTimeout ?? 10) * 1000,
    })

    // Enable WAL mode for better concurrent read performance
    this.db!.pragma('journal_mode = WAL')

    const versionRow = this.db!.prepare('SELECT sqlite_version() AS version').get() as { version: string }
    const latencyMs = Date.now() - start

    return { serverVersion: `SQLite ${versionRow.version}`, latencyMs }
  }

  async disconnect(): Promise<void> {
    if (this.db) {
      this.db.close()
      this.db = null
    }
  }

  isConnected(): boolean {
    return this.db !== null
  }

  async query(sql: string, params?: unknown[]): Promise<QueryResult> {
    if (!this.db) throw new Error('Not connected')
    const queryId = `sqlite-${++this.queryCounter}`
    const start = Date.now()

    // Determine if this is a read or write statement
    const trimmed = sql.trim().toUpperCase()
    const isRead = trimmed.startsWith('SELECT') || trimmed.startsWith('PRAGMA') ||
                   trimmed.startsWith('EXPLAIN') || trimmed.startsWith('WITH')

    if (isRead) {
      const stmt = this.db.prepare(sql)
      const rows = (params ? stmt.all(...params) : stmt.all()) as Record<string, unknown>[]
      const executionTimeMs = Date.now() - start

      // Derive columns from first row or statement columns
      const columns: ColumnMeta[] = stmt.columns().map((c) => ({
        name: c.name,
        dataType: c.type || 'text',
        nullable: true,
      }))

      const truncated = rows.length >= 10000
      return {
        queryId,
        columns,
        rows: rows.slice(0, 10000),
        rowCount: rows.length,
        executionTimeMs,
        truncated,
      }
    } else {
      const stmt = this.db.prepare(sql)
      const result = params ? stmt.run(...params) : stmt.run()
      const executionTimeMs = Date.now() - start

      return {
        queryId,
        columns: [],
        rows: [],
        rowCount: 0,
        affectedRows: result.changes,
        executionTimeMs,
        truncated: false,
      }
    }
  }

  async cancelQuery(_queryId: string): Promise<void> {
    // better-sqlite3 is synchronous — queries can't be cancelled
    // The operation completes before this could be called
  }

  async getSchemas(): Promise<SchemaInfo[]> {
    // SQLite has no schema concept — return a single "main" schema
    return [{ name: 'main', isDefault: true }]
  }

  async getTables(_schema?: string): Promise<TableInfo[]> {
    if (!this.db) throw new Error('Not connected')

    const tables = this.db.prepare(`
      SELECT name, type
      FROM sqlite_master
      WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%'
      ORDER BY name
    `).all() as Array<{ name: string; type: string }>

    return tables.map((t) => ({
      name: t.name,
      schema: 'main',
      type: t.type as 'table' | 'view',
    }))
  }

  async getColumns(table: string, _schema?: string): Promise<ColumnInfo[]> {
    if (!this.db) throw new Error('Not connected')

    const columns = this.db.prepare(`PRAGMA table_info(${quoteIdent(table)})`).all() as Array<{
      cid: number; name: string; type: string; notnull: number; dflt_value: string | null; pk: number
    }>

    // Get foreign keys
    const fks = this.db.prepare(`PRAGMA foreign_key_list(${quoteIdent(table)})`).all() as Array<{
      id: number; seq: number; table: string; from: string; to: string
    }>
    const fkMap = new Map<string, { table: string; column: string }>()
    for (const fk of fks) {
      fkMap.set(fk.from, { table: fk.table, column: fk.to })
    }

    return columns.map((c) => ({
      name: c.name,
      dataType: c.type || 'text',
      nullable: !c.notnull,
      defaultValue: c.dflt_value,
      isPrimaryKey: c.pk > 0,
      isForeignKey: fkMap.has(c.name),
      foreignKeyRef: fkMap.get(c.name),
      ordinalPosition: c.cid + 1,
    }))
  }

  async getIndexes(table: string, _schema?: string): Promise<IndexInfo[]> {
    if (!this.db) throw new Error('Not connected')

    const indexes = this.db.prepare(`PRAGMA index_list(${quoteIdent(table)})`).all() as Array<{
      seq: number; name: string; unique: number; origin: string; partial: number
    }>

    const result: IndexInfo[] = []
    for (const idx of indexes) {
      const cols = this.db.prepare(`PRAGMA index_info(${quoteIdent(idx.name)})`).all() as Array<{
        seqno: number; cid: number; name: string
      }>

      result.push({
        name: idx.name,
        columns: cols.map((c) => c.name),
        isUnique: !!idx.unique,
        isPrimary: idx.origin === 'pk',
        type: 'btree', // SQLite only has btree
      })
    }

    return result
  }

  async getConstraints(table: string, _schema?: string): Promise<ConstraintInfo[]> {
    if (!this.db) throw new Error('Not connected')
    const constraints: ConstraintInfo[] = []

    // Primary key
    const columns = this.db.prepare(`PRAGMA table_info(${quoteIdent(table)})`).all() as Array<{
      name: string; pk: number
    }>
    const pkCols = columns.filter((c) => c.pk > 0).map((c) => c.name)
    if (pkCols.length > 0) {
      constraints.push({
        name: `pk_${table}`,
        type: 'primary_key',
        columns: pkCols,
      })
    }

    // Foreign keys
    const fks = this.db.prepare(`PRAGMA foreign_key_list(${quoteIdent(table)})`).all() as Array<{
      id: number; seq: number; table: string; from: string; to: string
    }>
    const fkGroups = new Map<number, { table: string; from: string[]; to: string[] }>()
    for (const fk of fks) {
      if (!fkGroups.has(fk.id)) {
        fkGroups.set(fk.id, { table: fk.table, from: [], to: [] })
      }
      const group = fkGroups.get(fk.id)!
      group.from.push(fk.from)
      group.to.push(fk.to)
    }
    for (const [id, group] of fkGroups) {
      constraints.push({
        name: `fk_${table}_${id}`,
        type: 'foreign_key',
        columns: group.from,
        foreignTable: group.table,
        foreignColumns: group.to,
      })
    }

    return constraints
  }

  async getPrimaryKeyColumns(table: string, _schema?: string): Promise<string[]> {
    if (!this.db) throw new Error('Not connected')
    const columns = this.db.prepare(`PRAGMA table_info(${quoteIdent(table)})`).all() as Array<{
      name: string; pk: number
    }>
    return columns.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => c.name)
  }

  async getServerVersion(): Promise<string> {
    if (!this.db) throw new Error('Not connected')
    const row = this.db.prepare('SELECT sqlite_version() AS version').get() as { version: string }
    return `SQLite ${row.version}`
  }

  async getCurrentDatabase(): Promise<string> {
    return this.dbPath
  }

  async setReadOnly(_enabled: boolean): Promise<void> {
    // SQLite doesn't have session-level read-only mode
    // Permission enforcement is handled at the query classifier level
  }
}
