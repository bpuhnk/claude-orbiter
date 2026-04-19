import { useState, useCallback, useEffect } from 'react'
import { type NodeProps } from '@xyflow/react'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { useResizable } from '../../hooks/useResizable'
import { CardHandles } from './CardHandles'
import { ResizeGrip } from './ResizeGrip'
import { FontScaleControl, useNodeScale } from './FontScaleControl'
import { SchemaTree } from './SchemaTree'
import { useGroupContext } from './GroupContext'
import type { DatabaseConfig, DatabaseType, DatabasePermissionLevel, SchemaInfo, TableInfo } from '../../../shared/database-types'
import { qualifiedTable, buildShowIndexesQuery } from '../../../shared/sql-utils'

// ─── Default Ports ───

const DEFAULT_PORTS: Record<DatabaseType, number> = {
  postgresql: 5432,
  mysql: 3306,
  sqlite: 0,
}

// ─── Connection Form ───

interface SavedConnectionEntry {
  id: string
  label: string
  config: DatabaseConfig
}

function ConnectionForm({
  onConnect,
  onTest,
  isConnecting,
  error,
  savedConnections,
  onDeleteSaved,
}: {
  onConnect: (config: DatabaseConfig, password: string) => void
  onTest: (config: DatabaseConfig, password: string) => void
  isConnecting: boolean
  error: string | null
  savedConnections: SavedConnectionEntry[]
  onDeleteSaved: (id: string) => void
}) {
  const [dbType, setDbType] = useState<DatabaseType>('postgresql')
  const [useConnectionString, setUseConnectionString] = useState(false)
  const [connectionString, setConnectionString] = useState('')
  const [host, setHost] = useState('localhost')
  const [port, setPort] = useState('5432')
  const [database, setDatabase] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [ssl, setSsl] = useState<DatabaseConfig['ssl']>('prefer')
  const [permissionLevel, setPermissionLevel] = useState<DatabasePermissionLevel>('read-write')
  const [filePath, setFilePath] = useState('')
  const [persistSession, setPersistSession] = useState(true)
  const [persistCredentials, setPersistCredentials] = useState(false)
  const [testResult, setTestResult] = useState<{ success: boolean; error?: string; latencyMs?: number } | null>(null)

  const loadSavedConnection = (saved: SavedConnectionEntry) => {
    const c = saved.config
    setDbType(c.type)
    setSsl(c.ssl || 'prefer')
    setPermissionLevel(c.permissionLevel)
    setPersistSession(c.persistSession)
    setPersistCredentials(c.persistCredentials)
    if (c.filePath) {
      setFilePath(c.filePath)
      setUseConnectionString(false)
    } else if (c.connectionString) {
      setConnectionString(c.connectionString)
      setUseConnectionString(true)
    } else {
      setHost(c.host || 'localhost')
      setPort(String(c.port || DEFAULT_PORTS[c.type]))
      setDatabase(c.database || '')
      setUsername(c.username || '')
      setUseConnectionString(false)
    }
    setPassword('')
    setTestResult(null)
  }

  const isSQLite = dbType === 'sqlite'

  const buildConfig = (): DatabaseConfig => ({
    type: dbType,
    ...(isSQLite
      ? { filePath }
      : useConnectionString
        ? { connectionString }
        : { host, port: parseInt(port) || DEFAULT_PORTS[dbType], database, username }),
    ssl: isSQLite ? 'disable' : ssl,
    persistSession,
    persistCredentials: isSQLite ? false : (persistSession && persistCredentials),
    permissionLevel,
  })

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setTestResult(null)
    onConnect(buildConfig(), password)
  }

  const handleTest = async () => {
    setTestResult(null)
    onTest(buildConfig(), password)
  }

  const inputClass = 'w-full bg-surface text-theme-primary border border-border rounded px-[0.5em] py-[0.3em] text-[0.75em] focus:outline-none focus:border-accent transition'
  const labelClass = 'text-[0.65em] text-theme-secondary font-medium mb-[0.15em]'
  const selectClass = 'w-full bg-surface text-theme-primary border border-border rounded px-[0.4em] py-[0.3em] text-[0.75em] focus:outline-none focus:border-accent transition appearance-none'

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-[0.5em] p-[0.6em]">
      {/* Saved Connections */}
      {savedConnections.length > 0 && (
        <div>
          <label className={labelClass}>Saved Connections</label>
          <div className="flex flex-col gap-[0.2em]">
            {savedConnections.map((sc) => (
              <div key={sc.id} className="flex items-center gap-[0.3em] group">
                <button
                  type="button"
                  onClick={() => loadSavedConnection(sc)}
                  className="flex-1 text-left px-[0.5em] py-[0.25em] text-[0.7em] text-theme-secondary bg-surface border border-border rounded hover:bg-border-subtle hover:text-theme-primary transition truncate"
                  title={sc.config.connectionString || `${sc.config.host || sc.config.filePath || ''}/${sc.config.database || ''}`}
                >
                  <span className="font-medium">{sc.label}</span>
                  <span className="text-theme-muted ml-[0.3em]">({sc.config.type})</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteSaved(sc.id)}
                  className="opacity-0 group-hover:opacity-100 px-[0.25em] py-[0.1em] text-[0.6em] text-theme-muted hover:text-red-400 transition"
                  title="Remove saved connection"
                >
                  &#10005;
                </button>
              </div>
            ))}
          </div>
          <div className="border-b border-border mt-[0.4em]" />
        </div>
      )}

      {/* Database Type */}
      <div>
        <label className={labelClass}>Database</label>
        <select
          value={dbType}
          onChange={(e) => {
            const t = e.target.value as DatabaseType
            setDbType(t)
            setPort(String(DEFAULT_PORTS[t]))
          }}
          className={selectClass}
        >
          <option value="postgresql" className="bg-neutral-800 text-neutral-100">PostgreSQL</option>
          <option value="mysql" className="bg-neutral-800 text-neutral-100">MySQL</option>
          <option value="sqlite" className="bg-neutral-800 text-neutral-100">SQLite</option>
        </select>
      </div>

      {/* SQLite: File Path */}
      {isSQLite ? (
        <div>
          <label className={labelClass}>Database File</label>
          <div className="flex gap-[0.3em]">
            <input
              type="text"
              value={filePath}
              onChange={(e) => setFilePath(e.target.value)}
              placeholder="/path/to/database.db"
              className={inputClass + ' flex-1'}
              spellCheck={false}
            />
            <button
              type="button"
              onClick={async () => {
                const file = await window.api.selectFile([
                  { name: 'SQLite Database', extensions: ['db', 'sqlite', 'sqlite3', 'db3'] },
                  { name: 'All Files', extensions: ['*'] },
                ])
                if (file) setFilePath(file)
              }}
              className="px-[0.5em] py-[0.3em] text-[0.7em] text-theme-secondary bg-surface border border-border rounded hover:bg-border-subtle transition flex-shrink-0"
            >
              Browse
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Connection String Toggle */}
          <label className="flex items-center gap-[0.4em] text-[0.65em] text-theme-secondary cursor-pointer">
            <input
              type="checkbox"
              checked={useConnectionString}
              onChange={(e) => setUseConnectionString(e.target.checked)}
              className="accent-accent"
            />
            Use connection string
          </label>

          {useConnectionString ? (
            <div>
              <label className={labelClass}>Connection String</label>
              <input
                type="text"
                value={connectionString}
                onChange={(e) => setConnectionString(e.target.value)}
                placeholder={dbType === 'mysql' ? 'mysql://user:pass@host:3306/db' : 'postgresql://user:pass@host:5432/db'}
                className={inputClass}
                spellCheck={false}
              />
            </div>
          ) : (
            <>
              <div className="grid grid-cols-[1fr_auto] gap-[0.4em]">
                <div>
                  <label className={labelClass}>Host</label>
                  <input type="text" value={host} onChange={(e) => setHost(e.target.value)} className={inputClass} spellCheck={false} />
                </div>
                <div className="w-[4em]">
                  <label className={labelClass}>Port</label>
                  <input type="text" value={port} onChange={(e) => setPort(e.target.value)} className={inputClass} />
                </div>
              </div>
              <div>
                <label className={labelClass}>Database</label>
                <input type="text" value={database} onChange={(e) => setDatabase(e.target.value)} placeholder={dbType === 'mysql' ? 'mydb' : 'postgres'} className={inputClass} spellCheck={false} />
              </div>
              <div>
                <label className={labelClass}>Username</label>
                <input type="text" value={username} onChange={(e) => setUsername(e.target.value)} className={inputClass} spellCheck={false} />
              </div>
              <div>
                <label className={labelClass}>Password</label>
                <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
              </div>
            </>
          )}
        </>
      )}

      {/* SSL — hidden for SQLite */}
      {!isSQLite && <div>
        <label className={labelClass}>SSL</label>
        <select value={ssl} onChange={(e) => setSsl(e.target.value as DatabaseConfig['ssl'])} className={selectClass}>
          <option value="disable" className="bg-neutral-800 text-neutral-100">Disable</option>
          <option value="prefer" className="bg-neutral-800 text-neutral-100">Prefer</option>
          <option value="require" className="bg-neutral-800 text-neutral-100">Require</option>
          <option value="verify-full" className="bg-neutral-800 text-neutral-100">Verify Full</option>
        </select>
      </div>}

      {/* Permission Level */}
      <div>
        <label className={labelClass}>Permission Level</label>
        <select value={permissionLevel} onChange={(e) => setPermissionLevel(e.target.value as DatabasePermissionLevel)} className={selectClass}>
          <option value="read-only" className="bg-neutral-800 text-neutral-100">Read Only</option>
          <option value="read-write" className="bg-neutral-800 text-neutral-100">Read / Write</option>
          <option value="admin" className="bg-neutral-800 text-neutral-100">Admin (DDL)</option>
        </select>
      </div>

      {/* Persistence */}
      <div className="flex flex-col gap-[0.2em]">
        <label className="flex items-center gap-[0.4em] text-[0.65em] text-theme-secondary cursor-pointer">
          <input type="checkbox" checked={persistSession} onChange={(e) => setPersistSession(e.target.checked)} className="accent-accent" />
          Remember connection (persist session)
        </label>
        {persistSession && !isSQLite && (
          <label className="flex items-center gap-[0.4em] text-[0.65em] text-theme-muted cursor-pointer pl-[1.2em]">
            <input type="checkbox" checked={persistCredentials} onChange={(e) => setPersistCredentials(e.target.checked)} className="accent-accent" />
            Store password (encrypted)
          </label>
        )}
      </div>

      {/* Error / Test Result */}
      {error && (
        <div className="text-[0.65em] text-red-400 bg-red-900/20 rounded px-[0.5em] py-[0.3em] break-words">
          {error}
        </div>
      )}
      {testResult && (
        <div className={`text-[0.65em] rounded px-[0.5em] py-[0.3em] ${
          testResult.success ? 'text-green-400 bg-green-900/20' : 'text-red-400 bg-red-900/20'
        }`}>
          {testResult.success
            ? `Connected (${testResult.latencyMs}ms)`
            : testResult.error || 'Connection failed'}
        </div>
      )}

      {/* Buttons */}
      <div className="flex gap-[0.4em]">
        <button
          type="button"
          onClick={handleTest}
          disabled={isConnecting}
          className="flex-1 px-[0.5em] py-[0.3em] text-[0.7em] text-theme-secondary bg-surface border border-border rounded hover:bg-border-subtle transition disabled:opacity-50"
        >
          Test
        </button>
        <button
          type="submit"
          disabled={isConnecting}
          className="flex-1 px-[0.5em] py-[0.3em] text-[0.7em] text-white bg-accent rounded hover:bg-accent/80 transition disabled:opacity-50"
        >
          {isConnecting ? 'Connecting...' : 'Connect'}
        </button>
      </div>
    </form>
  )
}

// ─── Permission Badge ───

function PermissionBadge({ level }: { level: DatabasePermissionLevel }) {
  const colors: Record<DatabasePermissionLevel, string> = {
    'read-only': 'bg-green-500/20 text-green-400',
    'read-write': 'bg-yellow-500/20 text-yellow-400',
    'admin': 'bg-red-500/20 text-red-400',
  }
  const labels: Record<DatabasePermissionLevel, string> = {
    'read-only': 'RO',
    'read-write': 'RW',
    'admin': 'ADMIN',
  }
  return (
    <span className={`px-[0.3em] py-[0.05em] rounded text-[0.55em] font-bold ${colors[level]}`}>
      {labels[level]}
    </span>
  )
}

// ─── DatabaseCard ───

export function DatabaseCard({ id }: NodeProps) {
  const dbCard = useOrbiterStore((s) => s.databases?.[id])
  const savedConnections = useOrbiterStore((s) => s.savedConnections)
  const initialSize = dbCard?.size
  const { size, onResizeStart } = useResizable({ defaultWidth: 320, defaultHeight: 420, initialSize, onResizeEnd: (s) => useOrbiterStore.getState().updateNodeSize(id, s) })
  const scale = useNodeScale(id)
  const groupCtx = useGroupContext()
  const inGroup = !!groupCtx

  const collapsed = dbCard?.collapsed ?? false
  const toggleCollapse = useOrbiterStore((s) => s.toggleCardCollapse)

  // Local state
  const [isConnecting, setIsConnecting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [connectionId, setConnectionId] = useState<string | null>(null)
  const [serverVersion, setServerVersion] = useState<string | null>(null)
  const [latencyMs, setLatencyMs] = useState<number | null>(null)
  const [schemas, setSchemas] = useState<SchemaInfo[]>([])
  const [tables, setTables] = useState<TableInfo[]>([])

  const isConnected = connectionId !== null

  const handleConnect = useCallback(async (config: DatabaseConfig, password: string) => {
    setIsConnecting(true)
    setError(null)
    try {
      const result = await window.api.db.connect({ config, password, cardId: id })
      setConnectionId(result.connectionId)
      setServerVersion(result.serverVersion)
      setLatencyMs(result.latencyMs)

      // Update store with connection state
      useOrbiterStore.getState().updateDatabaseCard(id, {
        status: 'connected',
        connectionId: result.connectionId,
        serverVersion: result.serverVersion,
        latencyMs: result.latencyMs,
        config,
      })

      // Auto-save this connection for future use
      useOrbiterStore.getState().saveConnection(config)

      // Load schema
      const [schemasResult, tablesResult] = await Promise.all([
        window.api.db.getSchemas(result.connectionId),
        window.api.db.getTables(result.connectionId),
      ])
      setSchemas(schemasResult)
      setTables(tablesResult)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setError(msg)
      useOrbiterStore.getState().updateDatabaseCard(id, { status: 'error', error: msg })
    } finally {
      setIsConnecting(false)
    }
  }, [id])

  const handleTest = useCallback(async (config: DatabaseConfig, password: string) => {
    // Test connection is handled by the form component via the result callback
    try {
      const result = await window.api.db.testConnection(config, password)
      // The form handles displaying this
      return result
    } catch {
      // Handled by form
    }
  }, [])

  const handleDisconnect = useCallback(async () => {
    if (connectionId) {
      await window.api.db.disconnect(connectionId)
      setConnectionId(null)
      setServerVersion(null)
      setSchemas([])
      setTables([])
      useOrbiterStore.getState().updateDatabaseCard(id, {
        status: 'disconnected',
        connectionId: null,
      })
    }
  }, [connectionId, id])

  const handleRefreshSchema = useCallback(async () => {
    if (!connectionId) return
    try {
      const [schemasResult, tablesResult] = await Promise.all([
        window.api.db.getSchemas(connectionId),
        window.api.db.getTables(connectionId),
      ])
      setSchemas(schemasResult)
      setTables(tablesResult)
    } catch (err) {
      console.error('Schema refresh failed:', err)
    }
  }, [connectionId])

  const handleContextAction = useCallback((action: string, table: TableInfo, schema: string) => {
    if (!connectionId) return
    const store = useOrbiterStore.getState()
    const currentDbType = dbCard?.config?.type || 'postgresql'

    // Helper: add a tab to existing QueryCard for this DB, or create a new one
    const openOrAddTab = (sql?: string, autoExecute?: boolean, params?: unknown[]) => {
      const existingQc = Object.values(store.queryCards).find((qc) => qc.parentDatabaseId === id)
      if (existingQc) {
        store.addQueryTab(existingQc.id, sql)
        // Auto-execute the new tab if requested
        if (autoExecute && sql) {
          const updated = useOrbiterStore.getState().queryCards[existingQc.id]
          const newTab = updated?.tabs[updated.tabs.length - 1]
          if (newTab) {
            window.api.db.executeQuery(connectionId, sql.trim(), params).then((result) => {
              useOrbiterStore.getState().updateQueryTab(existingQc.id, newTab.id, { result, isExecuting: false })
            }).catch((err) => {
              const msg = err instanceof Error ? err.message : String(err)
              useOrbiterStore.getState().updateQueryTab(existingQc.id, newTab.id, { error: msg, isExecuting: false })
            })
            useOrbiterStore.getState().updateQueryTab(existingQc.id, newTab.id, { isExecuting: true })
          }
        }
      } else {
        store.openQueryCard(id, connectionId, sql, autoExecute, params)
      }
    }

    if (action === 'select-top-100') {
      const sql = `SELECT * FROM ${qualifiedTable(table.name, schema)} LIMIT 100`
      openOrAddTab(sql, true)
    } else if (action === 'run-query') {
      openOrAddTab()
    } else if (action === 'edit-table') {
      store.openTableCard(id, connectionId, table.name, schema)
    } else if (action === 'show-indexes') {
      const { sql, params } = buildShowIndexesQuery(currentDbType, table.name, schema)
      openOrAddTab(sql, true, params.length > 0 ? params : undefined)
    }
  }, [connectionId, id, dbCard?.config?.type])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (connectionId) {
        window.api.db.disconnect(connectionId).catch(() => {})
      }
    }
  }, [connectionId])

  if (!dbCard) return null

  return (
    <div
      className={inGroup ? 'flex flex-col h-full overflow-hidden' : 'rounded-xl border border-border bg-surface-card shadow-lg flex flex-col overflow-hidden'}
      style={inGroup ? { fontSize: `${16 * scale}px` } : { width: size.width, height: collapsed ? 'auto' : size.height, fontSize: `${16 * scale}px` }}
    >
      {!inGroup && <CardHandles />}

      {/* Header — hidden when inside a group */}
      {!inGroup && (
      <div className="drag-handle__database flex items-center gap-[0.4em] px-[0.6em] py-[0.35em] bg-surface-elevated border-b border-border cursor-grab select-none">
        <svg viewBox="0 0 16 16" fill="none" className="w-[0.9em] h-[0.9em] flex-shrink-0" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
          <ellipse cx="8" cy="4" rx="5" ry="2" />
          <path d="M3 4v8c0 1.1 2.2 2 5 2s5-.9 5-2V4" />
          <path d="M3 8c0 1.1 2.2 2 5 2s5-.9 5-2" />
        </svg>
        <span className="text-[0.75em] font-semibold text-theme-primary truncate flex-1">
          {dbCard.config?.database || dbCard.config?.host || 'Database'}
        </span>
        {isConnected && <PermissionBadge level={dbCard.config?.permissionLevel || 'read-write'} />}
        {isConnected && (
          <span className="flex items-center gap-[0.2em]">
            <span className="w-[0.4em] h-[0.4em] rounded-full bg-green-400" />
            {latencyMs != null && (
              <span className="text-[0.55em] text-theme-muted">{latencyMs}ms</span>
            )}
          </span>
        )}
        <FontScaleControl nodeId={id} />
        <button
          onClick={() => toggleCollapse(id)}
          className="rounded p-[0.25em] text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
          title={collapsed ? 'Expand' : 'Collapse'}
          aria-label={collapsed ? 'Expand' : 'Collapse'}
        >
          <svg viewBox="0 0 16 16" fill="none" className="w-[0.875em] h-[0.875em]" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            {collapsed ? <path d="M6 4l4 4-4 4" /> : <path d="M4 6l4 4 4-4" />}
          </svg>
        </button>
        <button
          onClick={() => { if (connectionId) window.api.db.disconnect(connectionId).catch(() => {}); useOrbiterStore.getState().dismissDatabaseCard(id) }}
          className="rounded px-[0.375em] py-[0.125em] text-[0.625em] text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
          aria-label="Close"
        >
          &#10005;
        </button>
      </div>
      )}

      {/* Body */}
      {!collapsed && (
        <div className="nodrag nowheel flex-1 min-h-0 flex flex-col overflow-hidden" onWheel={(e) => e.stopPropagation()}>
          {!isConnected ? (
            <ConnectionForm
              onConnect={handleConnect}
              onTest={handleTest}
              isConnecting={isConnecting}
              error={error}
              savedConnections={savedConnections}
              onDeleteSaved={(scId) => useOrbiterStore.getState().deleteSavedConnection(scId)}
            />
          ) : (
            <>
              {/* Connected header bar */}
              <div className="flex items-center gap-[0.3em] px-[0.5em] py-[0.25em] bg-surface border-b border-border text-[0.6em]">
                <span className="text-theme-muted truncate flex-1" title={serverVersion || ''}>
                  {serverVersion?.split(' ').slice(0, 2).join(' ') || 'Connected'}
                </span>
                <button
                  onClick={() => handleContextAction('run-query', {} as TableInfo, 'public')}
                  className="px-[0.4em] py-[0.15em] text-theme-secondary hover:text-theme-primary hover:bg-border-subtle rounded transition"
                  title="New Query"
                >
                  + Query
                </button>
                <button
                  onClick={handleRefreshSchema}
                  className="px-[0.4em] py-[0.15em] text-theme-secondary hover:text-theme-primary hover:bg-border-subtle rounded transition"
                  title="Refresh Schema"
                >
                  Refresh
                </button>
                <button
                  onClick={handleDisconnect}
                  className="px-[0.4em] py-[0.15em] text-red-400 hover:text-red-300 hover:bg-red-900/20 rounded transition"
                  title="Disconnect"
                >
                  Disconnect
                </button>
              </div>

              {/* Schema tree */}
              <SchemaTree
                connectionId={connectionId}
                schemas={schemas}
                tables={tables}
                onContextAction={handleContextAction}
                onRefresh={handleRefreshSchema}
              />
            </>
          )}
        </div>
      )}

      {!collapsed && <ResizeGrip onMouseDown={onResizeStart} />}
    </div>
  )
}
