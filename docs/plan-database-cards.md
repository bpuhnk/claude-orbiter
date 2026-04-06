# Plan: Database Cards — Visual Database Integration

## Vision

Add database connectivity to Orbiter as first-class visual cards. Users can browse schemas, write and execute queries, view results in data grids, and eventually pipe data through Claude pipelines — all without leaving the canvas.

**Guiding principle:** Orbiter is the visual layer. We use battle-tested Node.js database drivers, not our own query engines.

---

## Card Architecture

### Entry Point — ProjectCard Database Button

The browser globe icon in ProjectCard is **replaced** with a database icon. Clicking it spawns a DatabaseCard on the canvas linked to that project. This is the primary way users create database connections.

### DatabaseCard (parent card — like ProjectCard)

The connection hub. One per database connection. Has **two visual states**:

**State 1: Login Form (disconnected)**
- Rendered inline on the card (no modal/overlay)
- Database type selector (PostgreSQL, MySQL, SQLite)
- Connection fields: host, port, database, username, password
- OR: connection string input (toggle between modes)
- SSL mode dropdown
- Permission level selector: `read-only` | `read-write` | `admin`
- Persist session / persist credentials checkboxes
- "Test Connection" and "Connect" buttons
- Error messages shown inline below the form

**State 2: Schema Browser (connected)**
- Connection status bar (green dot, server version, latency)
- Permission level badge (green/yellow/red)
- Schema tree: schemas → tables → columns, indexes, constraints
- **Left-click:** Select/highlight only (no action)
- **Right-click on table:** Context menu with:
  - "Select Top 100" → opens QueryCard (split: query + results, pre-loaded with `SELECT * FROM table LIMIT 100` and auto-executed)
  - "Run Query" → opens QueryCard (query editor only, empty, focused)
  - "Edit Table" → opens TableCard (AG Grid in edit mode for that table)
  - "Show Indexes" → opens QueryCard pre-loaded with index introspection query
  - "Copy Table Name" → clipboard
- **Right-click on column:** "Copy Column Name", "Filter by Column" (opens QueryCard with WHERE clause)
- Header actions: New Query, Refresh Schema, Disconnect

### QueryCard (child card — `parentDatabaseId`)

Split-pane query workspace. Spawned from DatabaseCard context menu actions.

- **Top pane:** Monaco editor with SQL language mode (switches per DB type)
- **Bottom pane:** AG Grid data grid for results (virtual-scrolled for large result sets)
- **Controls:** Run (Ctrl+Enter), Run Selection, Explain Plan, Format SQL, Stop
- **Tabs:** Multiple query tabs per card (like EditorCard tabs)
- **History:** Recent queries with timestamps and row counts
- **Results metadata:** Row count, execution time, affected rows (for mutations)
- **For mutations:** Shows affected row count, optional confirmation dialog when permission level is `read-write`
- **Pre-loaded mode:** When spawned from "Select Top 100", query is pre-filled and auto-executed on open

### TableCard (child card — `parentDatabaseId`)

Dedicated table editing view. Spawned from "Edit Table" context menu.

- Full AG Grid in **editable mode** for a single table
- Inline cell editing with type-aware inputs (text, number, date, boolean, null)
- Row operations: Insert row, delete row, duplicate row
- Tracks dirty cells — shows changed cells with visual indicator
- "Save Changes" button generates and executes the appropriate INSERT/UPDATE/DELETE statements
- Permission-gated: disabled in `read-only` mode, full CRUD in `read-write`/`admin`
- Pagination / virtual scroll for large tables

---

## Connectivity Layer

### Driver Architecture

All database I/O runs in the **main process** (Node.js). The renderer never touches connections directly.

```
Renderer (QueryCard)          Main Process                    Database
    │                              │                              │
    ├── ipc:db-execute-query ────> │                              │
    │                              ├── driver.query(sql) ───────> │
    │                              │ <── rows/stream ──────────── │
    │ <── ipc:db-query-result ──── │                              │
    │    (streamed chunks)         │                              │
```

### Supported Drivers (Phase 1)

| Database | Node.js Driver | Wire Protocol | Notes |
|----------|---------------|---------------|-------|
| PostgreSQL | `pg` (node-postgres) | PostgreSQL | Covers Supabase, Neon, CockroachDB, TimescaleDB |

### Phase 2 Drivers

| Database | Node.js Driver | Notes |
|----------|---------------|-------|
| SQLite | `better-sqlite3` | Native addon — requires electron-rebuild. Local dev, embedded DBs |
| MySQL | `mysql2` | Covers PlanetScale, TiDB, MariaDB |

### Phase 3+ Drivers

| Database | Driver | Notes |
|----------|--------|-------|
| SQL Server | `tedious` via `mssql` | Enterprise, Azure SQL |
| MongoDB | `mongodb` (official) | Document model — different schema tree, JS query syntax |
| Redis | `ioredis` | Key-value — minimal schema tree, command-based |

### Connection Management

```typescript
// New file: src/main/database/connection-manager.ts

interface DatabaseConnection {
  id: string
  cardId: string              // owning DatabaseCard
  config: DatabaseConfig
  status: 'connecting' | 'connected' | 'error' | 'disconnected'
  driver: DriverAdapter       // abstraction over pg/mysql2/better-sqlite3
  permissionLevel: 'read-only' | 'read-write' | 'admin'
  pool: ConnectionPool        // driver-native pooling
  lastActivity: number
}

interface DatabaseConfig {
  type: 'postgresql' | 'mysql' | 'sqlite'
  // TCP connections
  host?: string
  port?: number
  database?: string
  username?: string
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

  // Session & credential persistence
  persistSession: boolean     // true = card + child QueryCards survive app restart
                              // false = disposed on disconnect / app close
  persistCredentials: boolean // true = password encrypted via safeStorage (OS keychain)
                              // false = password held in-memory only, cleared on disconnect
}
```

### Session & Credential Lifecycle

**Two independent toggles** on every DatabaseCard:

| `persistSession` | `persistCredentials` | Behavior |
|---|---|---|
| `true` | `true` | Full persistence. Card + QueryCards survive restart. Auto-reconnect on startup using stored credentials. |
| `true` | `false` | Card layout persists, but password is gone. On startup, DatabaseCard shows "Enter password to reconnect" prompt. QueryCards remain but are disabled until authenticated. |
| `false` | `false` | Ephemeral. On disconnect or app close, DatabaseCard and all child QueryCards are disposed. Nothing written to disk. |
| `false` | `true` | Invalid / treated as `false`/`false`. No point storing credentials for a session that won't persist. |

**Credential flow:**
- **persist = true:** Password encrypted via `safeStorage.encryptString()`, stored in Orbiter's connection config file. Decrypted on reconnect.
- **persist = false:** Password held in a `Map<connectionId, string>` in the main process memory. Cleared when connection is closed, card is removed, or app exits. Never touches disk.
- **Connection strings:** Same rules apply. If the connection string contains a password and `persistCredentials` is false, we parse it out and hold only the password portion in memory.

**Auto-reconnect on startup** (when `persistSession` is true):
1. App loads saved DatabaseCard configs from store
2. For each, attempt `db:connect` with stored or prompted credentials
3. If connection fails → card shows error state with "Retry" / "Edit Connection" actions
4. Child QueryCards render in disabled state until parent connects
```

### Driver Adapter Interface

Uniform interface across all database types:

```typescript
// New file: src/main/database/driver-adapter.ts

interface DriverAdapter {
  connect(config: DatabaseConfig): Promise<void>
  disconnect(): Promise<void>
  
  // Query execution
  query(sql: string, params?: unknown[]): Promise<QueryResult>
  queryStream(sql: string, params?: unknown[]): AsyncGenerator<QueryResultChunk>
  
  // Schema introspection
  getSchemas(): Promise<SchemaInfo[]>
  getTables(schema?: string): Promise<TableInfo[]>
  getColumns(table: string, schema?: string): Promise<ColumnInfo[]>
  getIndexes(table: string, schema?: string): Promise<IndexInfo[]>
  getConstraints(table: string, schema?: string): Promise<ConstraintInfo[]>
  
  // Metadata
  getServerVersion(): Promise<string>
  getCurrentDatabase(): Promise<string>
  
  // Permission enforcement
  setReadOnly(enabled: boolean): Promise<void>
}

interface QueryResult {
  columns: ColumnMeta[]       // name, type, nullable
  rows: Record<string, unknown>[]
  rowCount: number
  affectedRows?: number       // for INSERT/UPDATE/DELETE
  executionTimeMs: number
  truncated: boolean          // true if we hit the row limit
  warnings?: string[]
}

interface QueryResultChunk {
  rows: Record<string, unknown>[]
  isLast: boolean
  totalSoFar: number
}
```

### Remote Server Support

Yes — fully supported. TCP is TCP.

- **Direct connection:** User provides host:port. Works for any reachable server (localhost, LAN, cloud VMs).
- **Cloud-hosted databases:** Supabase, Neon, PlanetScale, RDS, Cloud SQL — all expose standard wire protocols. User pastes their connection string.
- **SSH tunneling (Phase 2):** For servers behind bastion hosts. We'd spawn an SSH tunnel process and connect through localhost.
- **SSL/TLS:** Required for most cloud providers. Support `verify-full` mode with custom CA certs.

### Credential Storage

Governed by the `persistCredentials` flag on each connection (see Session & Credential Lifecycle above).

- **When persisted:** Encrypted via `safeStorage.encryptString()` (OS keychain on macOS/Windows, libsecret on Linux). Connection configs (minus passwords) stored in Orbiter's settings JSON. Passwords stored separately as encrypted blobs keyed by connection ID.
- **When not persisted:** Password held in a main-process `Map<connectionId, string>`. Cleared on disconnect, card disposal, or app exit. Never serialized to disk.
- **Connection strings with embedded passwords:** If `persistCredentials` is false, the password is extracted from the string and held in-memory. The sanitized connection string (password removed) is what gets saved to config if `persistSession` is true.

---

## Query Execution

### Execution Flow

```
User clicks Run (or Ctrl+Enter)
  → Renderer sends ipc:db-execute-query { connectionId, sql, params? }
  → Main process:
      1. Validate permission level vs query type
      2. Parse query to detect mutation (INSERT/UPDATE/DELETE/DROP/ALTER)
      3. If mutation + read-only mode → reject with clear error
      4. If mutation + read-write mode → execute (optional confirmation)
      5. If mutation + admin mode → execute directly
      6. Execute query via driver adapter
      7. Stream results back in chunks (1000 rows per chunk)
  → Renderer receives chunks, populates data grid progressively
```

### Query Classification

```typescript
// Simple statement classifier — not a full SQL parser
type QueryIntent = 'read' | 'write' | 'ddl' | 'admin' | 'unknown'

function classifyQuery(sql: string): QueryIntent {
  const normalized = sql.trim().toUpperCase()
  if (/^(SELECT|SHOW|DESCRIBE|EXPLAIN|WITH\s)/.test(normalized)) return 'read'
  if (/^(INSERT|UPDATE|DELETE|MERGE|UPSERT)/.test(normalized)) return 'write'
  if (/^(CREATE|ALTER|DROP|TRUNCATE|RENAME)/.test(normalized)) return 'ddl'
  if (/^(GRANT|REVOKE|VACUUM|REINDEX)/.test(normalized)) return 'admin'
  return 'unknown'
}
```

### Permission Enforcement Matrix

| Permission Level | read | write | ddl | admin | unknown |
|-----------------|------|-------|-----|-------|---------|
| `read-only`     | OK   | BLOCK | BLOCK | BLOCK | BLOCK |
| `read-write`    | OK   | OK (confirm?) | BLOCK | BLOCK | BLOCK |
| `admin`         | OK   | OK   | OK  | OK    | WARN   |

### Large Result Sets

- Default row limit: 10,000 rows per query
- Results streamed in chunks of 1,000 rows via IPC
- Data grid uses virtual scrolling (only renders visible rows)
- "Load more" button when limit is hit
- Export full results to CSV/JSON

### Query Cancellation

- PostgreSQL: `pg_cancel_backend(pid)` — clean server-side cancel
- MySQL: `KILL QUERY connection_id` — server-side cancel
- SQLite: `sqlite3_interrupt()` — via better-sqlite3
- Exposed as a "Stop" button on the QueryCard (mirrors Claude card's stop)

### Transaction Support (Phase 2)

- Manual transaction mode: BEGIN → multiple queries → COMMIT/ROLLBACK
- Visual transaction indicator on QueryCard
- Auto-rollback on card close if transaction is open

---

## IPC Interface

```typescript
// New IPC channels — added to ipc-handlers.ts

// Connection lifecycle
'db:connect'         → { config: DatabaseConfig } → { connectionId, serverVersion }
'db:disconnect'      → { connectionId } → void
'db:test-connection' → { config: DatabaseConfig } → { success, error?, latencyMs }

// Schema introspection
'db:get-schemas'     → { connectionId } → SchemaInfo[]
'db:get-tables'      → { connectionId, schema? } → TableInfo[]
'db:get-columns'     → { connectionId, table, schema? } → ColumnInfo[]
'db:get-indexes'     → { connectionId, table, schema? } → IndexInfo[]

// Query execution
'db:execute-query'   → { connectionId, sql, params? } → stream of QueryResultChunk
'db:cancel-query'    → { connectionId, queryId } → void
'db:explain-query'   → { connectionId, sql } → ExplainResult

// Utility
'db:export-results'  → { connectionId, queryId, format: 'csv' | 'json' } → filePath
```

---

## New Files

### Main Process

| File | Purpose | Est. Lines |
|------|---------|------------|
| `src/main/database/connection-manager.ts` | Connection pool lifecycle, credential storage | ~150 |
| `src/main/database/driver-adapter.ts` | Adapter interface + factory | ~60 |
| `src/main/database/drivers/postgresql.ts` | PG driver implementation | ~180 |
| `src/main/database/query-classifier.ts` | Statement classification + permission check | ~50 |
| `src/main/database/ipc-handlers.ts` | All db:* IPC handlers | ~120 |

### Renderer

| File | Purpose | Est. Lines |
|------|---------|------------|
| `src/renderer/components/Card/DatabaseCard.tsx` | Connection card: login form + schema browser (two states) | ~350 |
| `src/renderer/components/Card/QueryCard.tsx` | Split-pane: Monaco SQL editor + AG Grid results | ~350 |
| `src/renderer/components/Card/TableCard.tsx` | AG Grid in editable mode for single-table CRUD | ~250 |
| `src/renderer/components/Card/DataGrid.tsx` | Shared AG Grid wrapper with Orbiter theming | ~150 |
| `src/renderer/components/Card/SchemaTree.tsx` | Database object browser with right-click context menu | ~200 |

### Shared Types

| File | Purpose | Est. Lines |
|------|---------|------------|
| `src/shared/database-types.ts` | All DB interfaces, configs, results | ~120 |

### Modified Files

| File | Change |
|------|--------|
| `src/shared/types.ts` | Add DatabaseCard, QueryCard, TableCard to card/node types |
| `src/main/ipc-handlers.ts` | Register db:* handlers |
| `src/preload/index.ts` | Expose db:* API to renderer |
| `src/renderer/stores/orbiter-store.ts` | Database connection state, query/table card state |
| `src/renderer/components/Layout/Canvas.tsx` | Render DatabaseCard, QueryCard, TableCard node types |
| `src/renderer/components/Card/ProjectCard.tsx` | Replace browser globe icon with database icon + spawn handler |
| `package.json` | Add `pg`, `ag-grid-community`, `ag-grid-react` dependencies |

---

## Implementation Phases

### Phase 1: PostgreSQL + Core UI (MVP)
1. `database-types.ts` — shared type definitions
2. `driver-adapter.ts` — interface + factory
3. `drivers/postgresql.ts` — PG implementation with `pg`
4. `connection-manager.ts` — pool lifecycle + safeStorage credentials
5. `query-classifier.ts` — statement classification + permission enforcement
6. `database/ipc-handlers.ts` — wire up IPC
7. `DataGrid.tsx` — shared AG Grid wrapper with Orbiter theming
8. `SchemaTree.tsx` — tree component with right-click context menu
9. `DatabaseCard.tsx` — inline login form (disconnected) / schema browser (connected)
10. `QueryCard.tsx` — split-pane Monaco + AG Grid
11. `TableCard.tsx` — AG Grid editable mode for single-table CRUD
12. `ProjectCard.tsx` — replace browser globe with database icon
13. Wire into Canvas, store, preload

### Phase 2: SQLite + MySQL
14. `drivers/sqlite.ts` (native addon — electron-rebuild)
15. `drivers/mysql.ts`
16. DatabaseCard login form adapts fields per database type

### Phase 3: Pipeline Integration + SQL Autocomplete
17. DatabaseCard as pipeline source/target
18. Claude card db_query tool (query via pipeline)
19. Schema-aware Monaco autocomplete (table names, column names)
20. Auto-triggers on schema changes

### Phase 4: Advanced Features
21. SSH tunnel support
22. Transaction management UI
23. Query plan visualization (EXPLAIN → visual tree)
24. SQL Server + MongoDB drivers

---

## Decisions Made

1. **Data grid library:** AG Grid Community (MIT license). Handles virtual scrolling, column resize, sort, filter, cell selection, CSV export out of the box. Theme via AG Grid's CSS variables to match Orbiter's theme system.
2. **Session persistence:** Two independent toggles (`persistSession`, `persistCredentials`). Ephemeral sessions dispose all cards on disconnect. Persistent sessions auto-reconnect on startup.
3. **Credential storage:** `safeStorage` when persisted, in-memory `Map` when not. Passwords never stored in plain text on disk.
4. **Connection pooling:** One pool per DatabaseCard, shared across all child QueryCards.
5. **Entry point:** Database icon replaces browser globe in ProjectCard. Clicking spawns a DatabaseCard.
6. **Login form:** Built inline on the DatabaseCard (no modals/overlays on canvas). Card has two visual states: login form (disconnected) and schema browser (connected).
7. **Schema tree interaction:** Left-click selects only. Right-click opens context menu with "Select Top 100", "Run Query", "Edit Table", etc. This gives users choice before committing to an action.
8. **Three child card types:** QueryCard (split: Monaco + results), TableCard (AG Grid editable), and future query-only editor. "Select Top 100" → QueryCard pre-loaded + auto-executed. "Run Query" → QueryCard empty. "Edit Table" → TableCard.
9. **Phase 1 scope:** PostgreSQL only. SQLite deferred to Phase 2 (native addon complexity). MySQL also Phase 2.
10. **SQL autocomplete:** Deferred to Phase 3. Nice-to-have, not MVP.

## Open Questions

1. **Connection string parsing:** Use `pg-connection-string` for PG, or build a unified parser?
2. **Schema refresh:** Poll interval, manual only, or both?
3. **Result size limits:** 10K rows default — configurable per card?
4. **Multiple result sets:** Some queries return multiple result sets (stored procedures). Support in Phase 1?
5. **AG Grid theming:** AG Grid ships Quartz and Alpine themes with dark variants. Map Orbiter's CSS variables to AG Grid's `--ag-*` variables, or build a custom theme?
6. **TableCard save strategy:** Generate individual UPDATE/INSERT/DELETE per dirty row, or batch into a transaction?
