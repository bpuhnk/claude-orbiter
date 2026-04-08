import { useState, useCallback, useRef, useEffect } from 'react'
import { type NodeProps } from '@xyflow/react'
import * as monaco from 'monaco-editor'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { useResizable } from '../../hooks/useResizable'
import { CardHandles } from './CardHandles'
import { ResizeGrip } from './ResizeGrip'
import { FontScaleControl, useNodeScale } from './FontScaleControl'
import { DataGrid } from './DataGrid'

// ─── QueryCard (tabbed) ───

export function QueryCard({ id }: NodeProps) {
  // Custom equality: skip re-render when only tab sql content changes (Monaco owns that state)
  const queryCard = useOrbiterStore((s) => s.queryCards?.[id], (a, b) => {
    if (a === b) return true
    if (!a || !b) return false
    if (a.connectionId !== b.connectionId || a.activeTabIndex !== b.activeTabIndex) return false
    if (a.size !== b.size || a.position !== b.position) return false
    if (a.tabs.length !== b.tabs.length) return false
    for (let i = 0; i < a.tabs.length; i++) {
      const ta = a.tabs[i], tb = b.tabs[i]
      if (ta.id !== tb.id || ta.label !== tb.label || ta.isExecuting !== tb.isExecuting || ta.error !== tb.error || ta.result !== tb.result) return false
    }
    return true
  })
  const initialSize = queryCard?.size
  const { size, onResizeStart } = useResizable({ defaultWidth: 600, defaultHeight: 500, initialSize, onResizeEnd: (s) => useOrbiterStore.getState().updateNodeSize(id, s) })
  const scale = useNodeScale(id)

  const [splitRatio, setSplitRatio] = useState(0.4)
  const isDragging = useRef(false)
  const cardRef = useRef<HTMLDivElement>(null)

  // Monaco: one editor, multiple models (one per tab)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const monacoContainerRef = useRef<HTMLDivElement>(null)
  const modelsRef = useRef<Map<string, monaco.editor.ITextModel>>(new Map())
  const viewStatesRef = useRef<Map<string, monaco.editor.ICodeEditorViewState | null>>(new Map())
  const storeSyncTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())

  const tabs = queryCard?.tabs || []
  const activeTabIndex = queryCard?.activeTabIndex ?? 0
  const activeTab = tabs[activeTabIndex]

  // Create Monaco editor once
  useEffect(() => {
    if (!monacoContainerRef.current || editorRef.current) return
    const container = monacoContainerRef.current
    const editor = monaco.editor.create(container, {
      language: 'sql',
      theme: 'vs-dark',
      minimap: { enabled: false },
      lineNumbers: 'on',
      fontSize: 12,
      wordWrap: 'on',
      scrollBeyondLastLine: false,
      renderLineHighlight: 'line',
      tabSize: 2,
      automaticLayout: false,
    })
    editorRef.current = editor

    // Manual ResizeObserver for layout — avoids thrash from re-renders
    const resizeObserver = new ResizeObserver(() => {
      editorRef.current?.layout()
    })
    resizeObserver.observe(container)

    return () => {
      resizeObserver.disconnect()
      for (const timer of storeSyncTimersRef.current.values()) clearTimeout(timer)
      storeSyncTimersRef.current.clear()
      editor.dispose()
      editorRef.current = null
      // Dispose all models
      for (const model of modelsRef.current.values()) {
        model.dispose()
      }
      modelsRef.current.clear()
      viewStatesRef.current.clear()
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Sync active tab's model into editor
  useEffect(() => {
    const editor = editorRef.current
    if (!editor || !activeTab) return

    // Save current view state before switching
    const currentModel = editor.getModel()
    if (currentModel) {
      const currentTabId = [...modelsRef.current.entries()].find(([, m]) => m === currentModel)?.[0]
      if (currentTabId) {
        viewStatesRef.current.set(currentTabId, editor.saveViewState())
      }
    }

    // Get or create model for the active tab
    let model = modelsRef.current.get(activeTab.id)
    if (!model || model.isDisposed()) {
      model = monaco.editor.createModel(activeTab.sql, 'sql')
      modelsRef.current.set(activeTab.id, model)

      // Listen for changes and debounce sync back to store (per-tab timers)
      const tabId = activeTab.id
      model.onDidChangeContent(() => {
        const existing = storeSyncTimersRef.current.get(tabId)
        if (existing) clearTimeout(existing)
        storeSyncTimersRef.current.set(tabId, setTimeout(() => {
          storeSyncTimersRef.current.delete(tabId)
          const value = model!.getValue()
          useOrbiterStore.getState().updateQueryTab(id, tabId, { sql: value })
        }, 300))
      })
    }

    editor.setModel(model)

    // Restore view state if we have one
    const savedState = viewStatesRef.current.get(activeTab.id)
    if (savedState) {
      editor.restoreViewState(savedState)
    }

    editor.focus()
  }, [activeTab?.id, id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Clean up models and timers for removed tabs
  useEffect(() => {
    const tabIds = new Set(tabs.map((t) => t.id))
    for (const [tabId, model] of modelsRef.current.entries()) {
      if (!tabIds.has(tabId)) {
        const timer = storeSyncTimersRef.current.get(tabId)
        if (timer) { clearTimeout(timer); storeSyncTimersRef.current.delete(tabId) }
        model.dispose()
        modelsRef.current.delete(tabId)
        viewStatesRef.current.delete(tabId)
      }
    }
  }, [tabs])

  // Execute query for a specific tab — reads SQL from Monaco model (source of truth)
  const executeTab = useCallback(async (tabId: string, sqlText: string, params?: unknown[]) => {
    if (!queryCard?.connectionId) return
    // Read latest SQL from Monaco model, falling back to passed-in text
    const model = modelsRef.current.get(tabId)
    const currentSql = model ? model.getValue() : sqlText
    if (!currentSql.trim()) return
    // Flush any pending debounced store sync for this tab
    const pendingTimer = storeSyncTimersRef.current.get(tabId)
    if (pendingTimer) {
      clearTimeout(pendingTimer)
      storeSyncTimersRef.current.delete(tabId)
    }
    const store = useOrbiterStore.getState()
    store.updateQueryTab(id, tabId, { sql: currentSql, isExecuting: true, error: null })
    try {
      const result = await window.api.db.executeQuery(queryCard.connectionId, currentSql.trim(), params)
      store.updateQueryTab(id, tabId, { result, isExecuting: false, error: null })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      store.updateQueryTab(id, tabId, { result: null, isExecuting: false, error: msg })
    }
  }, [queryCard?.connectionId, id])

  // Auto-execute on first mount if flag set
  const autoExecuted = useRef(false)
  useEffect(() => {
    if (queryCard?.autoExecute && !autoExecuted.current && activeTab?.sql) {
      autoExecuted.current = true
      executeTab(activeTab.id, activeTab.sql, queryCard.autoExecuteParams)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Split pane drag
  const handleSplitDragStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    isDragging.current = true
    const startY = e.clientY
    const startRatio = splitRatio
    const containerHeight = cardRef.current?.clientHeight || 500

    const handleMove = (me: MouseEvent) => {
      if (!isDragging.current) return
      const dy = me.clientY - startY
      const headerHeight = 70
      const available = containerHeight - headerHeight
      const newRatio = Math.min(0.8, Math.max(0.15, startRatio + dy / available))
      setSplitRatio(newRatio)
    }

    const handleUp = () => {
      isDragging.current = false
      document.removeEventListener('mousemove', handleMove)
      document.removeEventListener('mouseup', handleUp)
    }

    document.addEventListener('mousemove', handleMove)
    document.addEventListener('mouseup', handleUp)
  }, [splitRatio])

  if (!queryCard) return null

  const bodyHeight = size.height - 70
  const editorHeight = Math.round(bodyHeight * splitRatio)
  const gridHeight = bodyHeight - editorHeight - 6

  return (
    <div
      ref={cardRef}
      className="rounded-xl border border-border bg-surface-card shadow-lg flex flex-col overflow-hidden"
      style={{ width: size.width, height: size.height, fontSize: `${16 * scale}px` }}
    >
      <CardHandles />

      {/* Tab bar */}
      <div className="drag-handle__queryCard flex items-center border-b border-border cursor-grab active:cursor-grabbing min-h-[2em]">
        <div className="flex-1 flex items-center min-w-0 overflow-x-auto scrollbar-none">
          {tabs.map((tab, i) => (
            <div
              key={tab.id}
              className={`nodrag group/tab flex items-center gap-[0.25em] px-[0.75em] py-[0.375em] text-[0.6875em] cursor-pointer border-r border-border-subtle min-w-0 flex-shrink-0 transition ${
                i === activeTabIndex
                  ? 'bg-surface-card text-theme-primary border-b-2 border-b-accent'
                  : 'bg-transparent text-theme-muted hover:text-theme-tertiary hover:bg-border-subtle'
              }`}
              onClick={() => useOrbiterStore.getState().setActiveQueryTab(id, i)}
            >
              {tab.isExecuting && (
                <span className="w-[0.375em] h-[0.375em] rounded-full bg-green-400 animate-pulse flex-shrink-0" />
              )}
              {tab.error && !tab.isExecuting && (
                <span className="w-[0.375em] h-[0.375em] rounded-full bg-red-400 flex-shrink-0" />
              )}
              {tab.result && !tab.error && !tab.isExecuting && (
                <span className="w-[0.375em] h-[0.375em] rounded-full bg-accent flex-shrink-0" />
              )}
              <span className="truncate max-w-[7.5em]">{tab.label}</span>
              {tabs.length > 1 && (
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    useOrbiterStore.getState().closeQueryTab(id, i)
                  }}
                  className="ml-[0.125em] opacity-0 group-hover/tab:opacity-100 text-theme-muted hover:text-theme-secondary transition flex-shrink-0"
                  aria-label={`Close ${tab.label}`}
                >
                  &#10005;
                </button>
              )}
            </div>
          ))}

          {/* Add tab button */}
          <button
            onClick={() => useOrbiterStore.getState().addQueryTab(id)}
            className="nodrag flex-shrink-0 px-[0.5em] py-[0.375em] text-[0.6875em] text-theme-muted hover:text-theme-secondary hover:bg-border-subtle transition"
            aria-label="New query tab"
            title="New query tab"
          >
            +
          </button>
        </div>

        <div className="flex items-center gap-[0.25em] nodrag flex-shrink-0 px-[0.375em]">
          <FontScaleControl nodeId={id} />
          <button
            onClick={() => useOrbiterStore.getState().dismissQueryCard(id)}
            className="rounded px-[0.375em] py-[0.125em] text-[0.625em] text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
            aria-label="Close"
          >
            &#10005;
          </button>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex items-center gap-[0.3em] px-[0.5em] py-[0.2em] bg-surface border-b border-border">
        <button
          onClick={() => activeTab && executeTab(activeTab.id, activeTab.sql)}
          disabled={activeTab?.isExecuting}
          className="px-[0.5em] py-[0.15em] text-[0.65em] text-white bg-green-600 hover:bg-green-500 rounded transition disabled:opacity-50 flex items-center gap-[0.3em]"
        >
          {activeTab?.isExecuting ? (
            <>
              <span className="animate-spin">&#9696;</span>
              Running...
            </>
          ) : (
            <>
              <span>&#9654;</span>
              Run
            </>
          )}
        </button>
        {activeTab?.isExecuting && (
          <button
            onClick={() => {
              if (activeTab.result?.queryId && queryCard.connectionId) {
                window.api.db.cancelQuery(queryCard.connectionId, activeTab.result.queryId)
              }
            }}
            className="px-[0.5em] py-[0.15em] text-[0.65em] text-red-400 hover:text-red-300 border border-red-400/30 rounded transition"
          >
            Stop
          </button>
        )}
        <span className="flex-1" />
        {activeTab?.result && (
          <span className="text-[0.6em] text-theme-muted">
            {activeTab.result.affectedRows != null
              ? `${activeTab.result.affectedRows} rows affected`
              : `${activeTab.result.rowCount} rows`}
            {' '}({activeTab.result.executionTimeMs}ms)
            {activeTab.result.truncated && ' (truncated)'}
          </span>
        )}
      </div>

      {/* Split: Editor + Results */}
      <div className="nodrag nowheel flex-1 min-h-0 flex flex-col" onWheel={(e) => e.stopPropagation()}>
        {/* Editor pane */}
        <div style={{ height: editorHeight }} className="nodrag nowheel min-h-0 overflow-hidden">
          <div ref={monacoContainerRef} className="w-full h-full" />
        </div>

        {/* Splitter */}
        <div
          onMouseDown={handleSplitDragStart}
          className="h-[6px] bg-border hover:bg-accent/50 cursor-row-resize flex-shrink-0 flex items-center justify-center"
        >
          <div className="w-8 h-[2px] bg-theme-muted/30 rounded" />
        </div>

        {/* Results pane */}
        <div style={{ height: gridHeight }} className="min-h-0 overflow-hidden">
          {activeTab?.error ? (
            <div className="p-[0.5em] text-[0.7em] text-red-400 bg-red-900/10 h-full overflow-auto">
              <div className="font-semibold mb-[0.2em]">Error</div>
              <pre className="whitespace-pre-wrap font-mono text-[0.9em]">{activeTab.error}</pre>
            </div>
          ) : activeTab?.result ? (
            <DataGrid
              columns={activeTab.result.columns}
              rows={activeTab.result.rows}
              height="100%"
            />
          ) : (
            <div className="flex items-center justify-center h-full text-[0.7em] text-theme-muted">
              Run a query to see results
            </div>
          )}
        </div>
      </div>

      <ResizeGrip onMouseDown={onResizeStart} />
    </div>
  )
}
