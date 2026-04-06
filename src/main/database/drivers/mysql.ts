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

type MySQLPool = import('mysql2/promise').Pool
type MySQLRowDataPacket = import('mysql2/promise').RowDataPacket
type MySQLFieldPacket = import('mysql2/promise').FieldPacket

let mysql2Module: typeof import('mysql2/promise') | null = null

async function getMySQL(): Promise<typeof import('mysql2/promise')> {
  if (!mysql2Module) {
    mysql2Module = await import('mysql2/promise')
  }
  return mysql2Module
}

export class MySQLDriver implements DriverAdapter {
  private pool: MySQLPool | null = null
  private queryCounter = 0
  private readOnlyMode = false

  async connect(config: DatabaseConfig, password?: string): Promise<{ serverVersion: string; latencyMs: number }> {
    if (this.pool) {
      await this.pool.end().catch(() => {})
      this.pool = null
    }

    const mysql = await getMySQL()
    const start = Date.now()

    const poolConfig: Record<string, unknown> = {
      connectionLimit: config.maxPoolSize ?? 5,
      connectTimeout: (config.connectionTimeout ?? 10) * 1000,
      waitForConnections: true,
    }

    if (config.connectionString) {
      poolConfig.uri = config.connectionString
    } else {
      poolConfig.host = config.host || 'localhost'
      poolConfig.port = config.port || 3306
      poolConfig.database = config.database
      poolConfig.user = config.username
      poolConfig.password = password
    }

    if (config.ssl && config.ssl !== 'disable') {
      if (config.ssl === 'require' || config.ssl === 'prefer') {
        poolConfig.ssl = { rejectUnauthorized: false }
      } else if (config.ssl === 'verify-full') {
        const sslConfig: Record<string, unknown> = { rejectUnauthorized: true }
        if (config.sslCertPath) {
          const fs = await import('fs')
          sslConfig.ca = fs.readFileSync(config.sslCertPath, 'utf8')
        }
        poolConfig.ssl = sslConfig
      }
    }

    this.pool = mysql.createPool(poolConfig)

    // Test connection and get version
    const conn = await this.pool.getConnection()
    try {
      const [rows] = await conn.query('SELECT VERSION() AS version')
      const version = (rows as MySQLRowDataPacket[])[0]?.version || 'MySQL'

      if (config.permissionLevel === 'read-only') {
        await conn.query('SET SESSION TRANSACTION READ ONLY')
      }

      const latencyMs = Date.now() - start
      return { serverVersion: `MySQL ${version}`, latencyMs }
    } finally {
      conn.release()
    }
  }

  async disconnect(): Promise<void> {
    if (this.pool) {
      await this.pool.end()
      this.pool = null
    }
  }

  isConnected(): boolean {
    return this.pool !== null
  }

  async query(sql: string, params?: unknown[]): Promise<QueryResult> {
    if (!this.pool) throw new Error('Not connected')
    const queryId = `mysql-${++this.queryCounter}`
    const start = Date.now()

    const conn = await this.pool.getConnection()
    try {
      // Apply read-only if configured
      if (this.readOnlyMode) {
        await conn.query('SET SESSION TRANSACTION READ ONLY')
      }

      const [rows, fields] = await conn.query(sql, params)
      const executionTimeMs = Date.now() - start

      // For SELECT-like queries, rows is an array; for mutations, it's a ResultSetHeader
      const isResultSet = Array.isArray(rows)

      const columns: ColumnMeta[] = (fields as MySQLFieldPacket[] || []).map((f) => ({
        name: f.name,
        dataType: mysqlTypeToString(f.type),
        nullable: true,
      }))

      const resultRows = isResultSet ? (rows as Record<string, unknown>[]).slice(0, 10000) : []
      const affectedRows = !isResultSet ? (rows as any).affectedRows : undefined

      return {
        queryId,
        columns,
        rows: resultRows,
        rowCount: resultRows.length,
        affectedRows,
        executionTimeMs,
        truncated: isResultSet && (rows as unknown[]).length >= 10000,
      }
    } finally {
      conn.release()
    }
  }

  async cancelQuery(_queryId: string): Promise<void> {
    // MySQL cancellation requires KILL QUERY on a separate connection
    // For now, best-effort — the pool handles timeouts
  }

  async getSchemas(): Promise<SchemaInfo[]> {
    if (!this.pool) throw new Error('Not connected')
    const [rows] = await this.pool.query(`
      SELECT SCHEMA_NAME AS name,
             SCHEMA_NAME = DATABASE() AS is_default
      FROM INFORMATION_SCHEMA.SCHEMATA
      WHERE SCHEMA_NAME NOT IN ('information_schema', 'mysql', 'performance_schema', 'sys')
      ORDER BY SCHEMA_NAME = DATABASE() DESC, SCHEMA_NAME
    `)
    return (rows as MySQLRowDataPacket[]).map((r) => ({
      name: r.name as string,
      isDefault: !!r.is_default,
    }))
  }

  async getTables(schema?: string): Promise<TableInfo[]> {
    if (!this.pool) throw new Error('Not connected')
    const schemaFilter = schema || 'DATABASE()'
    const [rows] = await this.pool.query(`
      SELECT TABLE_NAME AS name,
             TABLE_SCHEMA AS \`schema\`,
             CASE TABLE_TYPE
               WHEN 'BASE TABLE' THEN 'table'
               WHEN 'VIEW' THEN 'view'
               ELSE 'table'
             END AS type,
             TABLE_ROWS AS row_count_estimate
      FROM INFORMATION_SCHEMA.TABLES
      WHERE TABLE_SCHEMA = ${schema ? '?' : 'DATABASE()'}
      ORDER BY TABLE_NAME
    `, schema ? [schema] : [])

    return (rows as MySQLRowDataPacket[]).map((r) => ({
      name: r.name as string,
      schema: r.schema as string,
      type: r.type as 'table' | 'view',
      rowCountEstimate: r.row_count_estimate != null ? Number(r.row_count_estimate) : undefined,
    }))
  }

  async getColumns(table: string, schema?: string): Promise<ColumnInfo[]> {
    if (!this.pool) throw new Error('Not connected')
    const [rows] = await this.pool.query(`
      SELECT
        COLUMN_NAME AS column_name,
        DATA_TYPE AS data_type,
        IS_NULLABLE = 'YES' AS nullable,
        COLUMN_DEFAULT AS column_default,
        ORDINAL_POSITION AS ordinal_position,
        COLUMN_KEY = 'PRI' AS is_primary_key,
        COLUMN_KEY = 'MUL' AS is_foreign_key
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = ${schema ? '?' : 'DATABASE()'} AND TABLE_NAME = ?
      ORDER BY ORDINAL_POSITION
    `, schema ? [schema, table] : [table])

    // Get FK references
    const [fkRows] = await this.pool.query(`
      SELECT
        COLUMN_NAME AS column_name,
        REFERENCED_TABLE_NAME AS foreign_table,
        REFERENCED_COLUMN_NAME AS foreign_column
      FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
      WHERE TABLE_SCHEMA = ${schema ? '?' : 'DATABASE()'} AND TABLE_NAME = ?
        AND REFERENCED_TABLE_NAME IS NOT NULL
    `, schema ? [schema, table] : [table])

    const fkMap = new Map<string, { table: string; column: string }>()
    for (const fk of fkRows as MySQLRowDataPacket[]) {
      fkMap.set(fk.column_name as string, {
        table: fk.foreign_table as string,
        column: fk.foreign_column as string,
      })
    }

    return (rows as MySQLRowDataPacket[]).map((r) => ({
      name: r.column_name as string,
      dataType: r.data_type as string,
      nullable: !!r.nullable,
      defaultValue: (r.column_default as string | null) ?? null,
      isPrimaryKey: !!r.is_primary_key,
      isForeignKey: !!r.is_foreign_key,
      foreignKeyRef: fkMap.get(r.column_name as string),
      ordinalPosition: r.ordinal_position as number,
    }))
  }

  async getIndexes(table: string, schema?: string): Promise<IndexInfo[]> {
    if (!this.pool) throw new Error('Not connected')
    const [rows] = await this.pool.query(`
      SELECT
        INDEX_NAME AS index_name,
        NOT NON_UNIQUE AS is_unique,
        INDEX_NAME = 'PRIMARY' AS is_primary,
        INDEX_TYPE AS index_type,
        GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) AS columns_csv
      FROM INFORMATION_SCHEMA.STATISTICS
      WHERE TABLE_SCHEMA = ${schema ? '?' : 'DATABASE()'} AND TABLE_NAME = ?
      GROUP BY INDEX_NAME, NON_UNIQUE, INDEX_TYPE
      ORDER BY INDEX_NAME = 'PRIMARY' DESC, INDEX_NAME
    `, schema ? [schema, table] : [table])

    return (rows as MySQLRowDataPacket[]).map((r) => ({
      name: r.index_name as string,
      columns: (r.columns_csv as string).split(','),
      isUnique: !!r.is_unique,
      isPrimary: !!r.is_primary,
      type: r.index_type as string,
    }))
  }

  async getConstraints(table: string, schema?: string): Promise<ConstraintInfo[]> {
    if (!this.pool) throw new Error('Not connected')
    const [rows] = await this.pool.query(`
      SELECT
        tc.CONSTRAINT_NAME AS name,
        tc.CONSTRAINT_TYPE AS constraint_type,
        GROUP_CONCAT(DISTINCT kcu.COLUMN_NAME) AS columns_csv,
        kcu.REFERENCED_TABLE_NAME AS foreign_table,
        GROUP_CONCAT(DISTINCT kcu.REFERENCED_COLUMN_NAME) AS foreign_columns_csv
      FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc
      LEFT JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE kcu
        ON kcu.CONSTRAINT_NAME = tc.CONSTRAINT_NAME
        AND kcu.TABLE_SCHEMA = tc.TABLE_SCHEMA
        AND kcu.TABLE_NAME = tc.TABLE_NAME
      WHERE tc.TABLE_SCHEMA = ${schema ? '?' : 'DATABASE()'} AND tc.TABLE_NAME = ?
      GROUP BY tc.CONSTRAINT_NAME, tc.CONSTRAINT_TYPE, kcu.REFERENCED_TABLE_NAME
      ORDER BY tc.CONSTRAINT_TYPE, tc.CONSTRAINT_NAME
    `, schema ? [schema, table] : [table])

    return (rows as MySQLRowDataPacket[]).map((r) => {
      const typeMap: Record<string, ConstraintInfo['type']> = {
        'PRIMARY KEY': 'primary_key',
        'FOREIGN KEY': 'foreign_key',
        'UNIQUE': 'unique',
        'CHECK': 'check',
      }
      return {
        name: r.name as string,
        type: typeMap[r.constraint_type as string] || 'check',
        columns: (r.columns_csv as string || '').split(',').filter(Boolean),
        foreignTable: r.foreign_table as string | undefined,
        foreignColumns: r.foreign_columns_csv ? (r.foreign_columns_csv as string).split(',') : undefined,
      }
    })
  }

  async getPrimaryKeyColumns(table: string, schema?: string): Promise<string[]> {
    if (!this.pool) throw new Error('Not connected')
    const [rows] = await this.pool.query(`
      SELECT COLUMN_NAME
      FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
      WHERE TABLE_SCHEMA = ${schema ? '?' : 'DATABASE()'} AND TABLE_NAME = ?
        AND CONSTRAINT_NAME = 'PRIMARY'
      ORDER BY ORDINAL_POSITION
    `, schema ? [schema, table] : [table])
    return (rows as MySQLRowDataPacket[]).map((r) => r.COLUMN_NAME as string)
  }

  async getServerVersion(): Promise<string> {
    if (!this.pool) throw new Error('Not connected')
    const [rows] = await this.pool.query('SELECT VERSION() AS version')
    return `MySQL ${(rows as MySQLRowDataPacket[])[0]?.version || 'Unknown'}`
  }

  async getCurrentDatabase(): Promise<string> {
    if (!this.pool) throw new Error('Not connected')
    const [rows] = await this.pool.query('SELECT DATABASE() AS db')
    return (rows as MySQLRowDataPacket[])[0]?.db || 'Unknown'
  }

  async setReadOnly(enabled: boolean): Promise<void> {
    this.readOnlyMode = enabled
    // Per-connection enforcement happens in query() via getConnection + SET SESSION
  }
}

// ─── MySQL Field Type Mapping ───

function mysqlTypeToString(typeId: number | undefined): string {
  if (typeId === undefined) return 'unknown'
  const map: Record<number, string> = {
    0: 'decimal', 1: 'tinyint', 2: 'smallint', 3: 'int',
    4: 'float', 5: 'double', 7: 'timestamp', 8: 'bigint',
    9: 'mediumint', 10: 'date', 11: 'time', 12: 'datetime',
    13: 'year', 15: 'varchar', 16: 'bit', 245: 'json',
    246: 'decimal', 252: 'blob', 253: 'varchar', 254: 'char',
    255: 'geometry',
  }
  return map[typeId] || `type:${typeId}`
}
