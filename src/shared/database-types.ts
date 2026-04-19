// ─── Database Types ───

export type DatabaseType = 'postgresql' | 'mysql' | 'sqlite'

export type DatabasePermissionLevel = 'read-only' | 'read-write' | 'admin'

export type DatabaseConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error'

// ─── Connection Config ───

export interface DatabaseConfig {
  type: DatabaseType
  // TCP connections
  host?: string
  port?: number
  database?: string
  username?: string
  // Password is NOT stored here — see credential lifecycle
  ssl?: 'disable' | 'prefer' | 'require' | 'verify-full'
  sslCertPath?: string
  // Connection string (alternative to individual fields)
  connectionString?: string
  // SQLite
  filePath?: string
  // Common
  connectionTimeout?: number  // default 10s
  idleTimeout?: number        // default 300s
  maxPoolSize?: number        // default 5
  // Persistence
  persistSession: boolean
  persistCredentials: boolean
  // Permission
  permissionLevel: DatabasePermissionLevel
}

// ─── Schema Introspection ───

export interface SchemaInfo {
  name: string
  isDefault: boolean
}

export interface TableInfo {
  name: string
  schema: string
  type: 'table' | 'view' | 'materialized_view'
  rowCountEstimate?: number
}

export interface ColumnInfo {
  name: string
  dataType: string
  nullable: boolean
  defaultValue: string | null
  isPrimaryKey: boolean
  isForeignKey: boolean
  foreignKeyRef?: { table: string; column: string }
  ordinalPosition: number
}

export interface IndexInfo {
  name: string
  columns: string[]
  isUnique: boolean
  isPrimary: boolean
  type: string  // btree, hash, gin, gist, etc.
}

export interface ConstraintInfo {
  name: string
  type: 'primary_key' | 'foreign_key' | 'unique' | 'check' | 'exclusion'
  columns: string[]
  foreignTable?: string
  foreignColumns?: string[]
  checkExpression?: string
}

// ─── Query Execution ───

export interface ColumnMeta {
  name: string
  dataType: string
  nullable?: boolean
}

export interface QueryResult {
  queryId: string
  columns: ColumnMeta[]
  rows: Record<string, unknown>[]
  rowCount: number
  affectedRows?: number
  executionTimeMs: number
  truncated: boolean
  warnings?: string[]
}

export interface QueryResultChunk {
  queryId: string
  columns?: ColumnMeta[]     // sent only on first chunk
  rows: Record<string, unknown>[]
  isLast: boolean
  totalSoFar: number
}

// ─── Query Classification ───

export type QueryIntent = 'read' | 'write' | 'ddl' | 'admin' | 'unknown'

// ─── Card State ───

export interface DatabaseCardState {
  id: string
  config: DatabaseConfig
  status: DatabaseConnectionStatus
  connectionId: string | null   // assigned by connection-manager on connect
  serverVersion: string | null
  latencyMs: number | null
  error: string | null
  // Schema cache (populated after connect)
  schemas: SchemaInfo[]
  tables: TableInfo[]
  expandedNodes: Set<string>    // track expanded tree nodes
  position?: { x: number; y: number }
  size?: { width: number; height: number }
  collapsed?: boolean
}

export interface QueryTab {
  id: string
  label: string
  sql: string
  result: QueryResult | null
  isExecuting: boolean
  error: string | null
}

export interface QueryCardState {
  id: string
  parentDatabaseId: string
  tabs: QueryTab[]
  activeTabIndex: number
  position?: { x: number; y: number }
  size?: { width: number; height: number }
}

export interface TableCardState {
  id: string
  parentDatabaseId: string
  tableName: string
  schema: string
  columns: ColumnInfo[]
  rows: Record<string, unknown>[]
  totalRows: number
  page: number
  pageSize: number
  dirtyRows: Map<number, Record<string, unknown>>  // rowIndex → modified fields
  pendingInserts: Record<string, unknown>[]
  pendingDeletes: Set<number>                       // rowIndex
  isLoading: boolean
  error: string | null
  position?: { x: number; y: number }
  size?: { width: number; height: number }
}

// ─── Serialization ───

export interface SerializedDatabaseCard {
  id: string
  config: DatabaseConfig      // password stripped if persistCredentials is false
  position?: { x: number; y: number }
  size?: { width: number; height: number }
  collapsed?: boolean
}

export interface SerializedQueryCard {
  id: string
  parentDatabaseId: string
  tabs: Array<{ id: string; label: string; sql: string }>
  activeTabIndex: number
  position?: { x: number; y: number }
  size?: { width: number; height: number }
}

export interface SerializedTableCard {
  id: string
  parentDatabaseId: string
  tableName: string
  schema: string
  position?: { x: number; y: number }
  size?: { width: number; height: number }
}

// ─── IPC Request/Response Types ───

export interface DbConnectRequest {
  config: DatabaseConfig
  password?: string
  cardId: string
}

export interface DbConnectResponse {
  connectionId: string
  serverVersion: string
  latencyMs: number
}

export interface DbQueryRequest {
  connectionId: string
  sql: string
  params?: unknown[]
}

export interface DbSchemaRequest {
  connectionId: string
  schema?: string
}

export interface DbTableDataRequest {
  connectionId: string
  table: string
  schema: string
  page: number
  pageSize: number
}

export interface DbSaveChangesRequest {
  connectionId: string
  table: string
  schema: string
  updates: Array<{ primaryKey: Record<string, unknown>; changes: Record<string, unknown> }>
  inserts: Record<string, unknown>[]
  deletes: Array<Record<string, unknown>>  // primary key values
}
