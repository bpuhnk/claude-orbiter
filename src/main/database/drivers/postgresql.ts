import type { Pool, PoolClient, QueryResultRow } from 'pg'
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

let pgModule: typeof import('pg') | null = null

async function getPg(): Promise<typeof import('pg')> {
  if (!pgModule) {
    pgModule = await import('pg')
  }
  return pgModule
}

export class PostgreSQLDriver implements DriverAdapter {
  private pool: Pool | null = null
  private activeQueries = new Map<string, PoolClient>()
  private queryCounter = 0
  private readOnlyMode = false

  async connect(config: DatabaseConfig, password?: string): Promise<{ serverVersion: string; latencyMs: number }> {
    // Guard against double-connect — close existing pool first
    if (this.pool) {
      await this.pool.end().catch(() => {})
      this.pool = null
    }

    const pg = await getPg()
    const start = Date.now()

    const dns = await import('dns')
    // Force IPv4 globally — pg uses net.connect internally which respects this
    dns.setDefaultResultOrder('ipv4first')

    const poolConfig: Record<string, unknown> = {
      max: config.maxPoolSize ?? 5,
      connectionTimeoutMillis: (config.connectionTimeout ?? 10) * 1000,
      idleTimeoutMillis: (config.idleTimeout ?? 300) * 1000,
      // Force IPv4 to avoid ENETUNREACH on systems without IPv6 connectivity
      lookup: (hostname: string, _opts: unknown, cb: (err: NodeJS.ErrnoException | null, address: string, family: number) => void) => {
        dns.lookup(hostname, { family: 4 }, cb)
      },
    }

    // Resolve hostname to IPv4 to avoid ENETUNREACH on systems without IPv6
    const resolveToIPv4 = async (hostname: string): Promise<string> => {
      if (/^[\d.]+$/.test(hostname) || hostname === 'localhost') return hostname
      try {
        const { resolve4 } = await import('dns/promises')
        const addresses = await resolve4(hostname)
        if (addresses.length > 0) return addresses[0]
      } catch { /* fall through to original hostname */ }
      return hostname
    }

    if (config.connectionString) {
      // Let pg parse the connection string natively (handles special chars in passwords).
      // Extract just the hostname to resolve IPv4, then override it.
      poolConfig.connectionString = config.connectionString
      try {
        // Extract hostname from connection string without full URL parsing
        // Format: postgresql://user:pass@HOST:port/db
        const hostMatch = config.connectionString.match(/@([^:/\s]+)/)
        if (hostMatch) {
          const resolved = await resolveToIPv4(hostMatch[1])
          if (resolved !== hostMatch[1]) {
            poolConfig.connectionString = config.connectionString.replace(
              `@${hostMatch[1]}`,
              `@${resolved}`
            )
          }
        }
      } catch { /* use original connection string */ }
    } else {
      poolConfig.host = await resolveToIPv4(config.host || 'localhost')
      poolConfig.port = config.port || 5432
      poolConfig.database = config.database || 'postgres'
      poolConfig.user = config.username
      poolConfig.password = password
    }

    // SSL configuration
    if (config.ssl && config.ssl !== 'disable') {
      if (config.ssl === 'require') {
        poolConfig.ssl = { rejectUnauthorized: false }
      } else if (config.ssl === 'verify-full') {
        const sslConfig: Record<string, unknown> = { rejectUnauthorized: true }
        if (config.sslCertPath) {
          const fs = await import('fs')
          sslConfig.ca = fs.readFileSync(config.sslCertPath, 'utf8')
        }
        poolConfig.ssl = sslConfig
      } else {
        // 'prefer' — try SSL, fall back to non-SSL
        poolConfig.ssl = { rejectUnauthorized: false }
      }
    }

    this.pool = new pg.Pool(poolConfig)

    // Test the connection
    const client = await this.pool.connect()
    try {
      const versionResult = await client.query('SELECT version()')
      const serverVersion = versionResult.rows[0]?.version || 'PostgreSQL'
      const latencyMs = Date.now() - start
      return { serverVersion, latencyMs }
    } finally {
      client.release()
    }
  }

  async disconnect(): Promise<void> {
    // Cancel all active queries
    for (const [, client] of this.activeQueries) {
      client.release()
    }
    this.activeQueries.clear()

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

    const queryId = `pg-${++this.queryCounter}`
    const client = await this.pool.connect()
    this.activeQueries.set(queryId, client)

    const start = Date.now()
    try {
      // Apply read-only per connection from pool
      if (this.readOnlyMode) {
        await client.query('SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY')
      }

      const result = await client.query(sql, params)
      const executionTimeMs = Date.now() - start

      const columns: ColumnMeta[] = result.fields.map((f) => ({
        name: f.name,
        dataType: pgTypeToString(f.dataTypeID),
        nullable: true,
      }))

      const rows = result.rows as Record<string, unknown>[]
      const truncated = rows.length >= 10000

      return {
        queryId,
        columns,
        rows: rows.slice(0, 10000),
        rowCount: rows.length,
        affectedRows: result.command !== 'SELECT' ? result.rowCount ?? undefined : undefined,
        executionTimeMs,
        truncated,
      }
    } finally {
      this.activeQueries.delete(queryId)
      client.release()
    }
  }

  async cancelQuery(queryId: string): Promise<void> {
    const client = this.activeQueries.get(queryId)
    if (client) {
      // pg_cancel_backend via a separate connection
      if (this.pool) {
        try {
          const pidResult = await this.pool.query('SELECT pg_backend_pid()')
          // The client's PID is not directly accessible, but releasing it aborts
          client.release(true) // destroy the connection
          this.activeQueries.delete(queryId)
        } catch {
          // best effort
        }
      }
    }
  }

  async getSchemas(): Promise<SchemaInfo[]> {
    if (!this.pool) throw new Error('Not connected')
    const result = await this.pool.query(`
      SELECT schema_name,
             schema_name = current_schema() AS is_default
      FROM information_schema.schemata
      WHERE schema_name NOT IN ('information_schema', 'pg_catalog', 'pg_toast')
      ORDER BY schema_name = current_schema() DESC, schema_name
    `)
    return result.rows.map((r: QueryResultRow) => ({
      name: r.schema_name as string,
      isDefault: r.is_default as boolean,
    }))
  }

  async getTables(schema?: string): Promise<TableInfo[]> {
    if (!this.pool) throw new Error('Not connected')
    const schemaFilter = schema || 'public'
    const result = await this.pool.query(`
      SELECT t.table_name AS name,
             t.table_schema AS schema,
             CASE t.table_type
               WHEN 'BASE TABLE' THEN 'table'
               WHEN 'VIEW' THEN 'view'
               ELSE 'table'
             END AS type,
             c.reltuples::bigint AS row_count_estimate
      FROM information_schema.tables t
      LEFT JOIN pg_catalog.pg_class c ON c.relname = t.table_name
      LEFT JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace AND n.nspname = t.table_schema
      WHERE t.table_schema = $1
      ORDER BY t.table_name
    `, [schemaFilter])

    // Also get materialized views
    const matViews = await this.pool.query(`
      SELECT matviewname AS name, schemaname AS schema
      FROM pg_matviews
      WHERE schemaname = $1
      ORDER BY matviewname
    `, [schemaFilter])

    const tables: TableInfo[] = result.rows.map((r: QueryResultRow) => ({
      name: r.name as string,
      schema: r.schema as string,
      type: r.type as 'table' | 'view',
      rowCountEstimate: Number(r.row_count_estimate) || undefined,
    }))

    for (const mv of matViews.rows) {
      tables.push({
        name: mv.name as string,
        schema: mv.schema as string,
        type: 'materialized_view',
      })
    }

    return tables
  }

  async getColumns(table: string, schema?: string): Promise<ColumnInfo[]> {
    if (!this.pool) throw new Error('Not connected')
    const schemaFilter = schema || 'public'
    const result = await this.pool.query(`
      SELECT
        c.column_name,
        c.data_type,
        c.is_nullable = 'YES' AS nullable,
        c.column_default,
        c.ordinal_position,
        EXISTS (
          SELECT 1 FROM information_schema.key_column_usage kcu
          JOIN information_schema.table_constraints tc
            ON tc.constraint_name = kcu.constraint_name
            AND tc.table_schema = kcu.table_schema
          WHERE tc.constraint_type = 'PRIMARY KEY'
            AND kcu.table_schema = c.table_schema
            AND kcu.table_name = c.table_name
            AND kcu.column_name = c.column_name
        ) AS is_primary_key,
        EXISTS (
          SELECT 1 FROM information_schema.key_column_usage kcu
          JOIN information_schema.table_constraints tc
            ON tc.constraint_name = kcu.constraint_name
            AND tc.table_schema = kcu.table_schema
          WHERE tc.constraint_type = 'FOREIGN KEY'
            AND kcu.table_schema = c.table_schema
            AND kcu.table_name = c.table_name
            AND kcu.column_name = c.column_name
        ) AS is_foreign_key
      FROM information_schema.columns c
      WHERE c.table_schema = $1 AND c.table_name = $2
      ORDER BY c.ordinal_position
    `, [schemaFilter, table])

    // Get FK references
    const fkResult = await this.pool.query(`
      SELECT
        kcu.column_name,
        ccu.table_name AS foreign_table,
        ccu.column_name AS foreign_column
      FROM information_schema.key_column_usage kcu
      JOIN information_schema.table_constraints tc
        ON tc.constraint_name = kcu.constraint_name
        AND tc.table_schema = kcu.table_schema
      JOIN information_schema.constraint_column_usage ccu
        ON ccu.constraint_name = tc.constraint_name
        AND ccu.table_schema = tc.table_schema
      WHERE tc.constraint_type = 'FOREIGN KEY'
        AND kcu.table_schema = $1
        AND kcu.table_name = $2
    `, [schemaFilter, table])

    const fkMap = new Map<string, { table: string; column: string }>()
    for (const fk of fkResult.rows) {
      fkMap.set(fk.column_name as string, {
        table: fk.foreign_table as string,
        column: fk.foreign_column as string,
      })
    }

    return result.rows.map((r: QueryResultRow) => ({
      name: r.column_name as string,
      dataType: r.data_type as string,
      nullable: r.nullable as boolean,
      defaultValue: (r.column_default as string | null) ?? null,
      isPrimaryKey: r.is_primary_key as boolean,
      isForeignKey: r.is_foreign_key as boolean,
      foreignKeyRef: fkMap.get(r.column_name as string),
      ordinalPosition: r.ordinal_position as number,
    }))
  }

  async getIndexes(table: string, schema?: string): Promise<IndexInfo[]> {
    if (!this.pool) throw new Error('Not connected')
    const schemaFilter = schema || 'public'
    const result = await this.pool.query(`
      SELECT
        i.relname AS index_name,
        ix.indisunique AS is_unique,
        ix.indisprimary AS is_primary,
        am.amname AS index_type,
        array_agg(a.attname ORDER BY array_position(ix.indkey, a.attnum)) AS columns
      FROM pg_catalog.pg_index ix
      JOIN pg_catalog.pg_class i ON i.oid = ix.indexrelid
      JOIN pg_catalog.pg_class t ON t.oid = ix.indrelid
      JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
      JOIN pg_catalog.pg_am am ON am.oid = i.relam
      JOIN pg_catalog.pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(ix.indkey)
      WHERE n.nspname = $1 AND t.relname = $2
      GROUP BY i.relname, ix.indisunique, ix.indisprimary, am.amname
      ORDER BY ix.indisprimary DESC, i.relname
    `, [schemaFilter, table])

    return result.rows.map((r: QueryResultRow) => ({
      name: r.index_name as string,
      columns: r.columns as string[],
      isUnique: r.is_unique as boolean,
      isPrimary: r.is_primary as boolean,
      type: r.index_type as string,
    }))
  }

  async getConstraints(table: string, schema?: string): Promise<ConstraintInfo[]> {
    if (!this.pool) throw new Error('Not connected')
    const schemaFilter = schema || 'public'
    const result = await this.pool.query(`
      SELECT
        tc.constraint_name AS name,
        tc.constraint_type,
        array_agg(DISTINCT kcu.column_name) AS columns,
        ccu.table_name AS foreign_table,
        array_agg(DISTINCT ccu.column_name) FILTER (WHERE tc.constraint_type = 'FOREIGN KEY') AS foreign_columns,
        cc.check_clause
      FROM information_schema.table_constraints tc
      LEFT JOIN information_schema.key_column_usage kcu
        ON kcu.constraint_name = tc.constraint_name AND kcu.table_schema = tc.table_schema
      LEFT JOIN information_schema.constraint_column_usage ccu
        ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
        AND tc.constraint_type = 'FOREIGN KEY'
      LEFT JOIN information_schema.check_constraints cc
        ON cc.constraint_name = tc.constraint_name AND cc.constraint_schema = tc.table_schema
      WHERE tc.table_schema = $1 AND tc.table_name = $2
      GROUP BY tc.constraint_name, tc.constraint_type, ccu.table_name, cc.check_clause
      ORDER BY tc.constraint_type, tc.constraint_name
    `, [schemaFilter, table])

    return result.rows.map((r: QueryResultRow) => {
      const typeMap: Record<string, ConstraintInfo['type']> = {
        'PRIMARY KEY': 'primary_key',
        'FOREIGN KEY': 'foreign_key',
        'UNIQUE': 'unique',
        'CHECK': 'check',
        'EXCLUSION': 'exclusion',
      }
      return {
        name: r.name as string,
        type: typeMap[r.constraint_type as string] || 'check',
        columns: (r.columns as string[]) || [],
        foreignTable: r.foreign_table as string | undefined,
        foreignColumns: (r.foreign_columns as string[] | null) || undefined,
        checkExpression: r.check_clause as string | undefined,
      }
    })
  }

  async getPrimaryKeyColumns(table: string, schema?: string): Promise<string[]> {
    if (!this.pool) throw new Error('Not connected')
    const schemaFilter = schema || 'public'
    const result = await this.pool.query(`
      SELECT kcu.column_name
      FROM information_schema.key_column_usage kcu
      JOIN information_schema.table_constraints tc
        ON tc.constraint_name = kcu.constraint_name
        AND tc.table_schema = kcu.table_schema
      WHERE tc.constraint_type = 'PRIMARY KEY'
        AND kcu.table_schema = $1
        AND kcu.table_name = $2
      ORDER BY kcu.ordinal_position
    `, [schemaFilter, table])
    return result.rows.map((r: QueryResultRow) => r.column_name as string)
  }

  async getServerVersion(): Promise<string> {
    if (!this.pool) throw new Error('Not connected')
    const result = await this.pool.query('SELECT version()')
    return result.rows[0]?.version || 'Unknown'
  }

  async getCurrentDatabase(): Promise<string> {
    if (!this.pool) throw new Error('Not connected')
    const result = await this.pool.query('SELECT current_database()')
    return result.rows[0]?.current_database || 'Unknown'
  }

  async setReadOnly(enabled: boolean): Promise<void> {
    this.readOnlyMode = enabled
    // Per-connection enforcement happens in query() via getConnection + SET SESSION
  }
}

// ─── PG OID to Type Name Mapping ───

const PG_TYPE_MAP: Record<number, string> = {
  16: 'boolean',
  20: 'bigint',
  21: 'smallint',
  23: 'integer',
  25: 'text',
  700: 'real',
  701: 'double precision',
  1042: 'char',
  1043: 'varchar',
  1082: 'date',
  1083: 'time',
  1114: 'timestamp',
  1184: 'timestamptz',
  1186: 'interval',
  1700: 'numeric',
  2950: 'uuid',
  3802: 'jsonb',
  114: 'json',
  1009: 'text[]',
  1007: 'integer[]',
  1016: 'bigint[]',
}

function pgTypeToString(oid: number): string {
  return PG_TYPE_MAP[oid] || `oid:${oid}`
}
