import { useState, useCallback, useEffect, useRef } from 'react'
import { type NodeProps } from '@xyflow/react'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { useResizable } from '../../hooks/useResizable'
import { useMonacoEditor } from '../../hooks/useMonacoEditor'
import { CardHandles } from './CardHandles'
import { ResizeGrip } from './ResizeGrip'
import type { EditorTab } from '../../../shared/types'

function ChevronIcon({ collapsed, className }: { collapsed: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {collapsed
        ? <path d="M6 4l4 4-4 4" />
        : <path d="M4 6l4 4 4-4" />
      }
    </svg>
  )
}

// ─── MIME type helper ───

const EXT_MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  svg: 'image/svg+xml', webp: 'image/webp', bmp: 'image/bmp', ico: 'image/x-icon', avif: 'image/avif',
}

function getMimeType(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() || ''
  return EXT_MIME[ext] || 'image/png'
}

// ─── Image Viewer with zoom/pan ───

function ImageViewer({ filePath }: { filePath: string }) {
  const [dataUrl, setDataUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [dragging, setDragging] = useState(false)
  const dragStart = useRef({ x: 0, y: 0, ox: 0, oy: 0 })
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setDataUrl(null)
    setError(null)
    setZoom(1)
    setOffset({ x: 0, y: 0 })

    window.api.readFileBase64(filePath).then((result) => {
      if (result.success && result.data) {
        const mime = getMimeType(filePath)
        setDataUrl(`data:${mime};base64,${result.data}`)
      } else {
        setError(result.error || 'Failed to load image')
      }
    })
  }, [filePath])

  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.stopPropagation()
    const delta = e.deltaY > 0 ? 0.9 : 1.1
    setZoom((z) => Math.min(Math.max(z * delta, 0.1), 20))
  }, [])

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    setDragging(true)
    dragStart.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y }
  }, [offset])

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (!dragging) return
    const dx = e.clientX - dragStart.current.x
    const dy = e.clientY - dragStart.current.y
    setOffset({ x: dragStart.current.ox + dx, y: dragStart.current.oy + dy })
  }, [dragging])

  const handleMouseUp = useCallback(() => {
    setDragging(false)
  }, [])

  const resetView = useCallback(() => {
    setZoom(1)
    setOffset({ x: 0, y: 0 })
  }, [])

  if (error) {
    return (
      <div className="flex-1 flex items-center justify-center text-white/30 text-xs">
        {error}
      </div>
    )
  }

  if (!dataUrl) {
    return (
      <div className="flex-1 flex items-center justify-center text-white/30 text-xs">
        Loading...
      </div>
    )
  }

  return (
    <div className="nodrag nowheel flex-1 min-h-0 flex flex-col">
      {/* Toolbar */}
      <div className="flex items-center gap-1 px-2 py-1 border-b border-white/5 flex-shrink-0">
        <button
          onClick={() => setZoom((z) => Math.min(z * 1.25, 20))}
          className="px-1.5 py-0.5 rounded text-[10px] text-white/40 hover:text-white/70 hover:bg-white/10 transition"
          title="Zoom in"
        >
          +
        </button>
        <button
          onClick={() => setZoom((z) => Math.max(z * 0.8, 0.1))}
          className="px-1.5 py-0.5 rounded text-[10px] text-white/40 hover:text-white/70 hover:bg-white/10 transition"
          title="Zoom out"
        >
          &minus;
        </button>
        <button
          onClick={resetView}
          className="px-1.5 py-0.5 rounded text-[10px] text-white/40 hover:text-white/70 hover:bg-white/10 transition"
          title="Reset view"
        >
          Fit
        </button>
        <span className="text-[10px] text-white/20 ml-1">{Math.round(zoom * 100)}%</span>
      </div>

      {/* Image canvas */}
      <div
        ref={containerRef}
        className="flex-1 min-h-0 overflow-hidden relative"
        style={{ cursor: dragging ? 'grabbing' : 'grab', background: 'repeating-conic-gradient(#ffffff08 0% 25%, transparent 0% 50%) 50% / 16px 16px' }}
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
      >
        <div
          className="absolute inset-0 flex items-center justify-center"
          style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }}
        >
          <img
            src={dataUrl}
            alt=""
            className="max-w-none select-none"
            style={{ transform: `scale(${zoom})`, transformOrigin: 'center', imageRendering: zoom > 3 ? 'pixelated' : 'auto' }}
            draggable={false}
          />
        </div>
      </div>
    </div>
  )
}

// Extracted so useMonacoEditor hook only runs when not in focus mode
function EditorContent({ editorId, tabs, activeTabIndex, onDirtyChange }: {
  editorId: string
  tabs: EditorTab[]
  activeTabIndex: number
  onDirtyChange: (filePath: string, dirty: boolean) => void
}) {
  const { containerRef, cursorPosition, conflictFile, resolveConflict } = useMonacoEditor({
    editorId,
    tabs,
    activeTabIndex,
    onDirtyChange,
  })

  const activeTab = tabs[activeTabIndex]

  if (activeTab?.isImage) {
    return <ImageViewer filePath={activeTab.filePath} />
  }

  return (
    <>
      {/* Conflict banner */}
      {conflictFile && (
        <div className="nodrag flex items-center gap-2 px-3 py-1.5 bg-yellow-500/10 border-b border-yellow-500/20 text-[11px] text-yellow-300">
          <span className="flex-1 truncate">File changed on disk: {conflictFile.split('/').pop()}</span>
          <button
            onClick={() => resolveConflict('reload')}
            className="px-2 py-0.5 rounded bg-yellow-500/20 hover:bg-yellow-500/30 text-yellow-200 transition"
          >
            Reload
          </button>
          <button
            onClick={() => resolveConflict('keep')}
            className="px-2 py-0.5 rounded bg-white/5 hover:bg-white/10 text-white/50 transition"
          >
            Keep mine
          </button>
        </div>
      )}

      {/* Monaco editor container */}
      <div
        className="nodrag nowheel flex-1 min-h-0"
        onWheel={(e) => e.stopPropagation()}
      >
        <div ref={containerRef} className="w-full h-full" />
      </div>

      {/* Status bar */}
      <div className="nodrag flex items-center justify-between px-3 py-1 border-t border-white/5 text-[10px] text-white/30">
        <div className="flex items-center gap-3">
          {activeTab && (
            <>
              <span className="text-white/40">{activeTab.language}</span>
              <span>Ln {cursorPosition.line}, Col {cursorPosition.column}</span>
            </>
          )}
        </div>
        <span>UTF-8</span>
      </div>
    </>
  )
}

export function EditorCard({ id }: NodeProps) {
  const editor = useOrbiterStore((s) => s.editors[id])
  const isActive = useOrbiterStore((s) => s.activeEditorId === id)
  const inFocusMode = useOrbiterStore((s) =>
    s.focusModeProjectId !== null && s.focusModeTabs.some((t) => t.cardId === id)
  )
  const [collapsed, setCollapsed] = useState(false)
  const onResizeEnd = useCallback((s: { width: number; height: number }) => useOrbiterStore.getState().updateNodeSize(id, s), [id])
  const { size, onResizeStart } = useResizable({ defaultWidth: 600, defaultHeight: 450, minWidth: 300, minHeight: 200, initialSize: editor?.size, onResizeEnd })

  const onDirtyChange = useCallback((filePath: string, dirty: boolean) => {
    useOrbiterStore.getState().markEditorDirty(id, filePath, dirty)
  }, [id])

  if (!editor) return null

  return (
    <div
      className={`relative rounded-xl border bg-surface-card shadow-2xl shadow-black/30 flex flex-col overflow-hidden ${
        isActive ? 'border-accent/40' : 'border-white/10'
      }`}
      style={{ width: size.width, height: collapsed ? 'auto' : size.height }}
      onMouseDown={() => { if (!isActive) useOrbiterStore.getState().setActiveEditor(id) }}
    >
      <CardHandles />

      {/* Header with tabs */}
      <div className="drag-handle__editor flex items-center border-b border-white/10 cursor-grab active:cursor-grabbing min-h-[32px]">
        <div className="flex-1 flex items-center min-w-0 overflow-x-auto scrollbar-none">
          {editor.tabs.map((tab, i) => (
            <div
              key={tab.filePath}
              className={`nodrag group/tab flex items-center gap-1 px-3 py-1.5 text-[11px] cursor-pointer border-r border-white/5 min-w-0 flex-shrink-0 transition ${
                i === editor.activeTabIndex
                  ? 'bg-surface-card text-white/90 border-b-2 border-b-accent'
                  : 'bg-transparent text-white/40 hover:text-white/60 hover:bg-white/5'
              }`}
              onClick={() => useOrbiterStore.getState().setActiveTab(id, i)}
            >
              {tab.isDirty && (
                <span className="w-1.5 h-1.5 rounded-full bg-accent flex-shrink-0" />
              )}
              <span className="truncate max-w-[120px]">{tab.fileName}</span>
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  useOrbiterStore.getState().closeEditorTab(id, i)
                }}
                className="ml-0.5 opacity-0 group-hover/tab:opacity-100 text-white/30 hover:text-white/70 transition flex-shrink-0"
              >
                &#10005;
              </button>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-1 nodrag flex-shrink-0 px-1.5">
          <button
            onClick={() => useOrbiterStore.getState().zoomToNode(id)}
            className="rounded p-0.5 text-white/30 hover:text-white/60 hover:bg-white/10 transition"
            title="Zoom to fit"
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="8" cy="8" r="6" />
              <circle cx="8" cy="8" r="2.5" />
              <path d="M8 2v1.5M8 12.5V14M2 8h1.5M12.5 8H14" />
            </svg>
          </button>
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="rounded p-0.5 text-white/30 hover:text-white/60 hover:bg-white/10 transition"
            title={collapsed ? 'Expand' : 'Collapse'}
          >
            <ChevronIcon collapsed={collapsed} className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => useOrbiterStore.getState().dismissEditor(id)}
            className="rounded px-1.5 py-0.5 text-[10px] text-white/30 hover:text-white/60 hover:bg-white/10 transition"
          >
            &#10005;
          </button>
        </div>
      </div>

      {!collapsed && (
        <>
          {editor.isTutorial ? (
            <div className="nodrag nowheel flex-1 min-h-0 flex flex-col">
              <div className="flex-1 min-h-0 bg-[#1e1e2e] p-4 font-mono text-xs text-white/70 overflow-hidden">
                <div className="text-blue-400/60">import</div>
                <div><span className="text-blue-400/60">{'  '}</span><span className="text-yellow-300/60">{'{ createApp }'}</span> <span className="text-blue-400/60">from</span> <span className="text-green-400/60">'./app'</span></div>
                <div className="text-blue-400/60">import</div>
                <div><span className="text-blue-400/60">{'  '}</span><span className="text-yellow-300/60">{'{ router }'}</span> <span className="text-blue-400/60">from</span> <span className="text-green-400/60">'./routes'</span></div>
                <div className="mt-2"><span className="text-blue-400/60">const</span> <span className="text-white/80">app</span> = <span className="text-yellow-300/60">createApp</span>()</div>
                <div><span className="text-white/80">app</span>.<span className="text-yellow-300/60">use</span>(<span className="text-white/80">router</span>)</div>
                <div><span className="text-white/80">app</span>.<span className="text-yellow-300/60">listen</span>(<span className="text-orange-300/60">3000</span>)</div>
              </div>
              <div className="nodrag flex items-center justify-between px-3 py-1 border-t border-white/5 text-[10px] text-white/30">
                <div className="flex items-center gap-3">
                  <span className="text-white/40">typescript</span>
                  <span>Ln 7, Col 1</span>
                </div>
                <span>UTF-8</span>
              </div>
            </div>
          ) : (
            <>
              {inFocusMode && (
                <div className="absolute inset-0 top-[32px] z-10 flex items-center justify-center bg-surface-card text-white/20 text-xs">
                  Viewing in Focus Mode
                </div>
              )}
              <EditorContent
                editorId={id}
                tabs={editor.tabs}
                activeTabIndex={editor.activeTabIndex}
                onDirtyChange={onDirtyChange}
              />
            </>
          )}
        </>
      )}

      {!collapsed && <ResizeGrip onMouseDown={onResizeStart} />}
    </div>
  )
}
