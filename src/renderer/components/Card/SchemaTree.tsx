import { useState, useCallback, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import type { SchemaInfo, TableInfo, ColumnInfo } from '../../../shared/database-types'

// ─── Icons ───

function ChevronIcon({ expanded }: { expanded: boolean }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className="w-[0.7em] h-[0.7em] flex-shrink-0" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {expanded ? <path d="M4 6l4 4 4-4" /> : <path d="M6 4l4 4-4 4" />}
    </svg>
  )
}

function TableIcon({ type }: { type: 'table' | 'view' | 'materialized_view' }) {
  if (type === 'view') {
    return <span className="text-blue-400 text-[0.65em] flex-shrink-0">V</span>
  }
  if (type === 'materialized_view') {
    return <span className="text-purple-400 text-[0.65em] flex-shrink-0">MV</span>
  }
  return (
    <svg viewBox="0 0 16 16" fill="none" className="w-[0.7em] h-[0.7em] flex-shrink-0" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="2" width="12" height="12" rx="1" />
      <line x1="2" y1="6" x2="14" y2="6" />
      <line x1="2" y1="10" x2="14" y2="10" />
      <line x1="6" y1="2" x2="6" y2="14" />
    </svg>
  )
}

function ColumnIcon({ isPk, isFk }: { isPk: boolean; isFk: boolean }) {
  if (isPk) return <span className="text-yellow-400 text-[0.55em] font-bold flex-shrink-0">PK</span>
  if (isFk) return <span className="text-blue-400 text-[0.55em] font-bold flex-shrink-0">FK</span>
  return <span className="text-theme-muted text-[0.55em] flex-shrink-0">col</span>
}

// ─── Context Menu ───

export interface SchemaContextAction {
  label: string
  action: string
  icon?: string
}

interface ContextMenuState {
  x: number
  y: number
  table: TableInfo
  schema: string
}

const TABLE_CONTEXT_ACTIONS: SchemaContextAction[] = [
  { label: 'Select Top 100', action: 'select-top-100' },
  { label: 'Run Query', action: 'run-query' },
  { label: 'Edit Table', action: 'edit-table' },
  { label: 'Show Indexes', action: 'show-indexes' },
  { label: 'Copy Table Name', action: 'copy-name' },
]

// ─── SchemaTree Component ───

interface SchemaTreeProps {
  connectionId: string
  schemas: SchemaInfo[]
  tables: TableInfo[]
  onContextAction: (action: string, table: TableInfo, schema: string) => void
  onRefresh: () => void
}

export function SchemaTree({ connectionId, schemas, tables, onContextAction, onRefresh }: SchemaTreeProps) {
  const [expandedSchemas, setExpandedSchemas] = useState<Set<string>>(() => {
    const defaultSchema = schemas.find((s) => s.isDefault)
    return new Set(defaultSchema ? [defaultSchema.name] : [])
  })
  const [expandedTables, setExpandedTables] = useState<Set<string>>(new Set())
  const [tableColumns, setTableColumns] = useState<Record<string, ColumnInfo[]>>({})
  const [selectedItem, setSelectedItem] = useState<string | null>(null)
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  const contextRef = useRef<HTMLDivElement>(null)

  // Close context menu on outside click
  useEffect(() => {
    if (!contextMenu) return
    const handler = (e: MouseEvent) => {
      if (contextRef.current && !contextRef.current.contains(e.target as Node)) {
        setContextMenu(null)
      }
    }
    document.addEventListener('mousedown', handler, true)
    return () => document.removeEventListener('mousedown', handler, true)
  }, [contextMenu])

  const toggleSchema = useCallback((name: string) => {
    setExpandedSchemas((prev) => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }, [])

  const toggleTable = useCallback(async (table: TableInfo) => {
    const key = `${table.schema}.${table.name}`
    setExpandedTables((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

    // Lazy-load columns
    if (!tableColumns[key]) {
      try {
        const columns = await window.api.db.getColumns(connectionId, table.name, table.schema)
        setTableColumns((prev) => ({ ...prev, [key]: columns }))
      } catch (err) {
        console.error('Failed to load columns:', err)
      }
    }
  }, [connectionId, tableColumns])

  const handleTableContextMenu = useCallback((e: React.MouseEvent, table: TableInfo, schema: string) => {
    e.preventDefault()
    e.stopPropagation()
    setContextMenu({ x: e.clientX, y: e.clientY, table, schema })
  }, [])

  const handleContextAction = useCallback((action: string) => {
    if (!contextMenu) return
    if (action === 'copy-name') {
      const fullName = contextMenu.schema === 'public'
        ? contextMenu.table.name
        : `${contextMenu.schema}.${contextMenu.table.name}`
      navigator.clipboard.writeText(fullName)
    } else {
      onContextAction(action, contextMenu.table, contextMenu.schema)
    }
    setContextMenu(null)
  }, [contextMenu, onContextAction])

  return (
    <div className="text-[0.7em] select-none overflow-y-auto overflow-x-hidden flex-1 min-h-0">
      {schemas.map((schema) => {
        const schemaTables = tables.filter((t) => t.schema === schema.name)
        const isExpanded = expandedSchemas.has(schema.name)

        return (
          <div key={schema.name}>
            {/* Schema row */}
            <button
              onClick={() => toggleSchema(schema.name)}
              className={`flex items-center gap-[0.3em] w-full px-[0.4em] py-[0.2em] hover:bg-border-subtle transition text-left ${
                selectedItem === `schema:${schema.name}` ? 'bg-border-subtle' : ''
              }`}
              onMouseDown={() => setSelectedItem(`schema:${schema.name}`)}
            >
              <ChevronIcon expanded={isExpanded} />
              <span className="text-theme-secondary font-medium truncate">
                {schema.name}
                {schema.isDefault && <span className="text-theme-muted ml-[0.3em]">(default)</span>}
              </span>
              <span className="text-theme-muted ml-auto text-[0.85em]">{schemaTables.length}</span>
            </button>

            {/* Tables */}
            {isExpanded && schemaTables.map((table) => {
              const tableKey = `${table.schema}.${table.name}`
              const isTableExpanded = expandedTables.has(tableKey)
              const cols = tableColumns[tableKey]

              return (
                <div key={tableKey}>
                  {/* Table row */}
                  <button
                    onClick={() => toggleTable(table)}
                    onContextMenu={(e) => handleTableContextMenu(e, table, schema.name)}
                    onMouseDown={() => setSelectedItem(`table:${tableKey}`)}
                    className={`flex items-center gap-[0.3em] w-full pl-[1.2em] pr-[0.4em] py-[0.15em] hover:bg-border-subtle transition text-left ${
                      selectedItem === `table:${tableKey}` ? 'bg-border-subtle' : ''
                    }`}
                  >
                    <ChevronIcon expanded={isTableExpanded} />
                    <TableIcon type={table.type} />
                    <span className="text-theme-primary truncate">{table.name}</span>
                    {table.rowCountEstimate != null && table.rowCountEstimate > 0 && (
                      <span className="text-theme-muted ml-auto text-[0.85em]">
                        ~{table.rowCountEstimate.toLocaleString()}
                      </span>
                    )}
                  </button>

                  {/* Columns */}
                  {isTableExpanded && cols && cols.map((col) => (
                    <div
                      key={`${tableKey}.${col.name}`}
                      className={`flex items-center gap-[0.3em] pl-[2.4em] pr-[0.4em] py-[0.1em] hover:bg-border-subtle transition cursor-default ${
                        selectedItem === `col:${tableKey}.${col.name}` ? 'bg-border-subtle' : ''
                      }`}
                      onMouseDown={() => setSelectedItem(`col:${tableKey}.${col.name}`)}
                    >
                      <ColumnIcon isPk={col.isPrimaryKey} isFk={col.isForeignKey} />
                      <span className="text-theme-primary truncate">{col.name}</span>
                      <span className="text-theme-muted ml-auto text-[0.85em] truncate max-w-[40%]">
                        {col.dataType}
                        {col.nullable ? '' : ' NOT NULL'}
                      </span>
                    </div>
                  ))}

                  {isTableExpanded && !cols && (
                    <div className="pl-[2.4em] py-[0.2em] text-theme-muted italic">Loading...</div>
                  )}
                </div>
              )
            })}
          </div>
        )
      })}

      {schemas.length === 0 && (
        <div className="text-theme-muted italic px-[0.5em] py-[0.5em]">No schemas found</div>
      )}

      {/* Context Menu — rendered via portal to escape card overflow clipping */}
      {contextMenu && createPortal(
        <div
          ref={contextRef}
          className="fixed z-[200] min-w-[160px] rounded-lg border border-border bg-surface-elevated shadow-xl py-1"
          style={{
            left: Math.min(contextMenu.x, window.innerWidth - 180),
            top: Math.min(contextMenu.y, window.innerHeight - (TABLE_CONTEXT_ACTIONS.length * 30 + 16)),
            fontSize: '14px', // fixed size since we're outside the card's scale
          }}
        >
          {TABLE_CONTEXT_ACTIONS.map((item) => (
            <button
              key={item.action}
              onClick={() => handleContextAction(item.action)}
              className="w-full px-3 py-1.5 text-left text-xs text-theme-secondary hover:bg-border-subtle transition"
            >
              {item.label}
            </button>
          ))}
        </div>,
        document.body
      )}
    </div>
  )
}
