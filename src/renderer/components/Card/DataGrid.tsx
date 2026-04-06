import { useMemo, useCallback, useRef } from 'react'
import { AgGridReact } from 'ag-grid-react'
import { ModuleRegistry, AllCommunityModule } from 'ag-grid-community'
import type { ColDef, GridReadyEvent, CellValueChangedEvent } from 'ag-grid-community'
import 'ag-grid-community/styles/ag-grid.css'
import 'ag-grid-community/styles/ag-theme-alpine.css'
import type { ColumnMeta } from '../../../shared/database-types'

// Register AG Grid community modules (required in v35+)
ModuleRegistry.registerModules([AllCommunityModule])

// Inject scrollbar styles for AG Grid containers
const scrollbarStyleId = 'orbiter-ag-grid-scrollbar'
if (!document.getElementById(scrollbarStyleId)) {
  const style = document.createElement('style')
  style.id = scrollbarStyleId
  style.textContent = `
    .ag-theme-alpine-dark ::-webkit-scrollbar { width: 8px; height: 8px; }
    .ag-theme-alpine-dark ::-webkit-scrollbar-track { background: #1f2937; }
    .ag-theme-alpine-dark ::-webkit-scrollbar-thumb { background: #6b7280; border-radius: 4px; }
    .ag-theme-alpine-dark ::-webkit-scrollbar-thumb:hover { background: #9ca3af; }
    .ag-theme-alpine-dark ::-webkit-scrollbar-corner { background: #1f2937; }
  `
  document.head.appendChild(style)
}

interface DataGridProps {
  columns: ColumnMeta[]
  rows: Record<string, unknown>[]
  editable?: boolean
  onCellValueChanged?: (event: CellValueChangedEvent) => void
  height?: string
  className?: string
}

export function DataGrid({ columns, rows, editable = false, onCellValueChanged, height = '100%', className = '' }: DataGridProps) {
  const gridRef = useRef<AgGridReact>(null)

  const colDefs = useMemo<ColDef[]>(() => {
    if (!columns.length) return []

    // Row number column
    const defs: ColDef[] = [{
      headerName: '#',
      valueGetter: (params) => params.node ? params.node.rowIndex! + 1 : '',
      width: 60,
      pinned: 'left',
      sortable: false,
      filter: false,
      editable: false,
      cellClass: 'text-theme-muted text-right',
    }]

    for (const col of columns) {
      defs.push({
        headerName: col.name,
        field: col.name,
        sortable: true,
        filter: true,
        resizable: true,
        editable,
        cellRenderer: (params: { value: unknown }) => {
          if (params.value === null) return '<span class="text-theme-muted italic">NULL</span>'
          if (params.value === undefined) return ''
          if (typeof params.value === 'object') return JSON.stringify(params.value)
          return String(params.value)
        },
        tooltipValueGetter: (params) => {
          if (params.value === null) return 'NULL'
          if (typeof params.value === 'object') return JSON.stringify(params.value, null, 2)
          return String(params.value)
        },
      })
    }
    return defs
  }, [columns, editable])

  const defaultColDef = useMemo<ColDef>(() => ({
    minWidth: 80,
    resizable: true,
  }), [])

  const onGridReady = useCallback((event: GridReadyEvent) => {
    event.api.sizeColumnsToFit()
  }, [])

  return (
    <div
      className={`ag-theme-alpine-dark w-full ${className}`}
      style={{
        height,
        '--ag-borders': 'solid 1px',
        '--ag-border-color': '#4b5563',
        '--ag-header-column-separator-display': 'block',
        '--ag-header-column-separator-color': '#6b7280',
        '--ag-header-column-separator-width': '1px',
        '--ag-header-column-separator-height': '60%',
        '--ag-column-border': 'solid 1px #374151',
        '--ag-row-border-color': '#374151',
        // Scrollbar
        '--ag-scrollbar-color': '#6b7280',
        '--ag-scrollbar-hover-color': '#9ca3af',
        '--ag-scrollbar-active-color': '#d1d5db',
      } as React.CSSProperties}
    >
      <AgGridReact
        ref={gridRef}
        rowData={rows}
        columnDefs={colDefs}
        defaultColDef={defaultColDef}
        onGridReady={onGridReady}
        onCellValueChanged={onCellValueChanged}
        animateRows={false}
        rowSelection="multiple"
        enableCellTextSelection
        suppressRowClickSelection
        getRowId={(params) => String(params.data.__rowIndex ?? params.data.__id ?? Math.random())}
      />
    </div>
  )
}
