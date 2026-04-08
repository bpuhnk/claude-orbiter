import { useState, useCallback, useEffect, useRef } from 'react'
import { type NodeProps } from '@xyflow/react'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { useResizable } from '../../hooks/useResizable'
import { CardHandles } from './CardHandles'
import { ResizeGrip } from './ResizeGrip'
import { FontScaleControl, useNodeScale } from './FontScaleControl'
import { DataGrid } from './DataGrid'
import type { ColumnInfo, QueryResult } from '../../../shared/database-types'
import { buildPagedSelect, buildCountQuery, buildUpdateStatement } from '../../../shared/sql-utils'
import type { CellValueChangedEvent } from 'ag-grid-community'

// ─── TableCard ───

export function TableCard({ id }: NodeProps) {
  const tableCard = useOrbiterStore((s) => s.tableCards?.[id])
  const dbCard = useOrbiterStore((s) => tableCard?.parentDatabaseId ? s.databases?.[tableCard.parentDatabaseId] : null)
  const initialSize = tableCard?.size
  const { size, onResizeStart } = useResizable({ defaultWidth: 700, defaultHeight: 500, initialSize, onResizeEnd: (s) => useOrbiterStore.getState().updateNodeSize(id, s) })
  const scale = useNodeScale(id)

  const [columns, setColumns] = useState<ColumnInfo[]>([])
  const [rows, setRows] = useState<Record<string, unknown>[]>([])
  const [primaryKeys, setPrimaryKeys] = useState<string[]>([])
  const [totalRows, setTotalRows] = useState(0)
  const [page, setPage] = useState(0)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dirtyRows, setDirtyRows] = useState<Map<number, Record<string, unknown>>>(new Map())
  const [isSaving, setIsSaving] = useState(false)
  const pageSize = 100

  const connectionId = tableCard?.connectionId
  const tableName = tableCard?.tableName
  const schema = tableCard?.schema || 'public'
  const isReadOnly = dbCard?.config?.permissionLevel === 'read-only'
  const dbType = dbCard?.config?.type || 'postgresql'

  // Load data
  const loadData = useCallback(async () => {
    if (!connectionId || !tableName) return
    setIsLoading(true)
    setError(null)
    try {
      // Get columns and primary keys
      const [cols, pks] = await Promise.all([
        window.api.db.getColumns(connectionId, tableName, schema),
        window.api.db.getPrimaryKeys(connectionId, tableName, schema),
      ])
      setColumns(cols)
      setPrimaryKeys(pks)

      // Get data page
      const offset = page * pageSize
      const paged = buildPagedSelect(dbType, tableName!, schema, pageSize, offset)
      const result = await window.api.db.executeQuery(connectionId, paged.sql, paged.params)

      // Get total row count
      let total: number
      if (dbType === 'postgresql' && result.rows.length > 0 && result.rows[0].__orb_total__ != null) {
        total = Number(result.rows[0].__orb_total__)
      } else {
        try {
          const countResult = await window.api.db.executeQuery(connectionId, buildCountQuery(tableName!, schema))
          total = Number(countResult.rows[0]?.cnt) || result.rows.length
        } catch {
          total = result.rows.length
        }
      }

      const cleanRows = result.rows.map((row, i) => {
        const { __orb_total__, ...rest } = row
        return { ...rest, __rowIndex: offset + i }
      })

      setRows(cleanRows)
      setTotalRows(total)
      setDirtyRows(new Map())
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setIsLoading(false)
    }
  }, [connectionId, tableName, schema, page])

  useEffect(() => {
    loadData()
  }, [loadData])

  const handleCellValueChanged = useCallback((event: CellValueChangedEvent) => {
    const rowIndex = event.data.__rowIndex as number
    const field = event.colDef.field!
    const newValue = event.newValue

    setDirtyRows((prev) => {
      const next = new Map(prev)
      const existing = next.get(rowIndex) || {}
      next.set(rowIndex, { ...existing, [field]: newValue })
      return next
    })
  }, [])

  const handleSave = useCallback(async () => {
    if (!connectionId || dirtyRows.size === 0 || primaryKeys.length === 0) return
    setIsSaving(true)
    setError(null)

    try {
      for (const [rowIndex, changes] of dirtyRows) {
        const row = rows.find((r) => r.__rowIndex === rowIndex)
        if (!row) continue

        const pkValues = primaryKeys.map((pk) => row[pk])
        const { sql, params } = buildUpdateStatement(dbType, tableName!, schema, primaryKeys, pkValues, changes)
        await window.api.db.executeQuery(connectionId, sql, params)
      }

      setDirtyRows(new Map())
      await loadData() // Refresh to show saved state
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setIsSaving(false)
    }
  }, [connectionId, dirtyRows, primaryKeys, rows, schema, tableName, loadData])

  const handleDiscard = useCallback(() => {
    setDirtyRows(new Map())
    loadData()
  }, [loadData])

  if (!tableCard) return null

  const totalPages = Math.ceil(totalRows / pageSize)
  const columnMetas = columns.map((c) => ({ name: c.name, dataType: c.dataType, nullable: c.nullable }))

  return (
    <div
      className="rounded-xl border border-border bg-surface-card shadow-lg flex flex-col overflow-hidden"
      style={{ width: size.width, height: size.height, fontSize: `${16 * scale}px` }}
    >
      <CardHandles />

      {/* Header */}
      <div className="drag-handle__tableCard flex items-center gap-[0.4em] px-[0.6em] py-[0.35em] bg-surface-elevated border-b border-border cursor-grab select-none">
        <svg viewBox="0 0 16 16" fill="none" className="w-[0.8em] h-[0.8em] flex-shrink-0" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2" y="2" width="12" height="12" rx="1" />
          <line x1="2" y1="6" x2="14" y2="6" />
          <line x1="2" y1="10" x2="14" y2="10" />
          <line x1="6" y1="2" x2="6" y2="14" />
        </svg>
        <span className="text-[0.7em] font-semibold text-theme-primary truncate flex-1">
          {schema !== 'public' ? `${schema}.` : ''}{tableName}
        </span>
        {isReadOnly && (
          <span className="px-[0.3em] py-[0.05em] rounded text-[0.55em] font-bold bg-green-500/20 text-green-400">
            RO
          </span>
        )}
        <FontScaleControl nodeId={id} />
        <button
          onClick={() => useOrbiterStore.getState().dismissTableCard(id)}
          className="rounded px-[0.375em] py-[0.125em] text-[0.625em] text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
          aria-label="Close"
        >
          &#10005;
        </button>
      </div>

      {/* Toolbar */}
      <div className="flex items-center gap-[0.3em] px-[0.5em] py-[0.2em] bg-surface border-b border-border">
        {dirtyRows.size > 0 && !isReadOnly && (
          <>
            <button
              onClick={handleSave}
              disabled={isSaving}
              className="px-[0.5em] py-[0.15em] text-[0.65em] text-white bg-green-600 hover:bg-green-500 rounded transition disabled:opacity-50"
            >
              {isSaving ? 'Saving...' : `Save ${dirtyRows.size} change${dirtyRows.size > 1 ? 's' : ''}`}
            </button>
            <button
              onClick={handleDiscard}
              className="px-[0.5em] py-[0.15em] text-[0.65em] text-theme-secondary hover:text-theme-primary border border-border rounded transition"
            >
              Discard
            </button>
            <span className="w-px h-[1em] bg-border mx-[0.2em]" />
          </>
        )}
        <button
          onClick={loadData}
          disabled={isLoading}
          className="px-[0.5em] py-[0.15em] text-[0.65em] text-theme-secondary hover:text-theme-primary hover:bg-border-subtle rounded transition disabled:opacity-50"
        >
          Refresh
        </button>
        <span className="flex-1" />
        <span className="text-[0.6em] text-theme-muted">
          {totalRows.toLocaleString()} rows
        </span>
        {totalPages > 1 && (
          <div className="flex items-center gap-[0.2em]">
            <button
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              className="px-[0.3em] py-[0.1em] text-[0.6em] text-theme-secondary hover:text-theme-primary disabled:opacity-30 transition"
            >
              &laquo;
            </button>
            <span className="text-[0.6em] text-theme-muted">
              {page + 1}/{totalPages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={page >= totalPages - 1}
              className="px-[0.3em] py-[0.1em] text-[0.6em] text-theme-secondary hover:text-theme-primary disabled:opacity-30 transition"
            >
              &raquo;
            </button>
          </div>
        )}
      </div>

      {/* Grid */}
      <div className="nodrag nowheel flex-1 min-h-0" onWheel={(e) => e.stopPropagation()}>
        {error ? (
          <div className="p-[0.5em] text-[0.7em] text-red-400 bg-red-900/10 h-full overflow-auto">
            {error}
          </div>
        ) : isLoading ? (
          <div className="flex items-center justify-center h-full text-[0.7em] text-theme-muted">
            Loading...
          </div>
        ) : (
          <DataGrid
            columns={columnMetas}
            rows={rows}
            editable={!isReadOnly}
            onCellValueChanged={handleCellValueChanged}
            height="100%"
          />
        )}
      </div>

      <ResizeGrip onMouseDown={onResizeStart} />
    </div>
  )
}
