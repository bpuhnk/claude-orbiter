import type {
  DatabaseConfig,
  DatabaseType,
  SchemaInfo,
  TableInfo,
  ColumnInfo,
  IndexInfo,
  ConstraintInfo,
  QueryResult,
  ColumnMeta,
} from '../../shared/database-types'

// ─── Driver Adapter Interface ───

export interface DriverAdapter {
  connect(config: DatabaseConfig, password?: string): Promise<{ serverVersion: string; latencyMs: number }>
  disconnect(): Promise<void>
  isConnected(): boolean

  // Query execution
  query(sql: string, params?: unknown[]): Promise<QueryResult>
  cancelQuery(queryId: string): Promise<void>

  // Schema introspection
  getSchemas(): Promise<SchemaInfo[]>
  getTables(schema?: string): Promise<TableInfo[]>
  getColumns(table: string, schema?: string): Promise<ColumnInfo[]>
  getIndexes(table: string, schema?: string): Promise<IndexInfo[]>
  getConstraints(table: string, schema?: string): Promise<ConstraintInfo[]>
  getPrimaryKeyColumns(table: string, schema?: string): Promise<string[]>

  // Metadata
  getServerVersion(): Promise<string>
  getCurrentDatabase(): Promise<string>

  // Permission enforcement
  setReadOnly(enabled: boolean): Promise<void>
}

// ─── Factory ───

export async function createDriver(type: DatabaseType): Promise<DriverAdapter> {
  switch (type) {
    case 'postgresql': {
      const { PostgreSQLDriver } = await import('./drivers/postgresql')
      return new PostgreSQLDriver()
    }
    case 'mysql': {
      const { MySQLDriver } = await import('./drivers/mysql')
      return new MySQLDriver()
    }
    case 'sqlite': {
      const { SQLiteDriver } = await import('./drivers/sqlite')
      return new SQLiteDriver()
    }
    default:
      throw new Error(`Unknown database type: ${type}`)
  }
}
