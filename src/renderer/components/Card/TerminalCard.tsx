import { useState, useCallback, useRef, useEffect } from 'react'
import { type NodeProps } from '@xyflow/react'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { useResizable } from '../../hooks/useResizable'
import { useTerminal } from '../../hooks/useTerminal'
import { CardHandles } from './CardHandles'
import { ResizeGrip } from './ResizeGrip'
import { FontScaleControl, useNodeScale } from './FontScaleControl'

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

// Extracted so useTerminal hook only runs when not in focus mode
function TerminalContent({ ptyId, status, scrollback, zoom }: { ptyId: string; status: 'running' | 'stopped'; scrollback?: string; zoom?: number }) {
  const { termRef } = useTerminal({ ptyId, status, scrollback, zoom })
  return (
    <div
      ref={termRef}
      className="nodrag nowheel overflow-hidden w-full h-full"
      onWheel={(e) => e.stopPropagation()}
    />
  )
}

export function TerminalCard({ id }: NodeProps) {
  const terminal = useOrbiterStore((s) => s.terminals[id])
  const inFocusMode = useOrbiterStore((s) =>
    s.focusModeProjectId !== null && s.focusModeBottomTabs.some((t) => t.cardId === id)
  )
  const collapsed = terminal?.collapsed ?? false
  const toggleCollapse = useOrbiterStore((s) => s.toggleCardCollapse)
  const setCollapsed = () => toggleCollapse(id)
  const [editing, setEditing] = useState(false)
  const [editValue, setEditValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (editing) { inputRef.current?.focus(); inputRef.current?.select() }
  }, [editing])

  const commitRename = () => {
    const trimmed = editValue.trim()
    setEditing(false)
    if (trimmed && trimmed !== terminal?.label) {
      useOrbiterStore.getState().renameNode(id, trimmed)
    }
  }
  const onResizeEnd = useCallback((s: { width: number; height: number }) => useOrbiterStore.getState().updateNodeSize(id, s), [id])
  const { size, onResizeStart } = useResizable({ defaultWidth: 480, defaultHeight: 320, initialSize: terminal?.size, onResizeEnd })

  const scale = useNodeScale(id)

  if (!terminal) return null

  const isStopped = terminal.status === 'stopped'
  const isClaudeTerminal = terminal.shell === 'claude'

  return (
    <div
      role="region"
      aria-label={`Terminal: ${terminal.label}`}
      className={`relative rounded-xl border bg-surface-terminal shadow-2xl shadow-black/30 transition-opacity duration-300 ${
        isStopped ? 'border-border-subtle opacity-60' : 'border-border'
      }`}
      data-theme-type="dark"
      style={{ width: size.width, height: collapsed ? 'auto' : size.height, fontSize: `${16 * scale}px` }}
    >
      <CardHandles />

      <div className="drag-handle__terminal flex items-center justify-between border-b border-border px-[0.75em] py-[0.5em] cursor-grab active:cursor-grabbing">
        <div className="flex items-center gap-[0.5em] min-w-0">
          {isClaudeTerminal ? (
            <svg viewBox="0 0 512 509.64" fill="currentColor" className={`w-[0.75em] h-[0.75em] flex-shrink-0 ${isStopped ? 'text-theme-faint' : 'text-accent'}`}>
              <path d="M142.27 316.619l73.655-41.326 1.238-3.589-1.238-1.996-3.589-.001-12.31-.759-42.084-1.138-36.498-1.516-35.361-1.896-8.897-1.895-8.34-10.995.859-5.484 7.482-5.03 10.717.935 23.683 1.617 35.537 2.452 25.782 1.517 38.193 3.968h6.064l.86-2.451-2.073-1.517-1.618-1.517-36.776-24.922-39.81-26.338-20.852-15.166-11.273-7.683-5.687-7.204-2.451-15.721 10.237-11.273 13.75.935 3.513.936 13.928 10.716 29.749 23.027 38.848 28.612 5.687 4.727 2.275-1.617.278-1.138-2.553-4.271-21.13-38.193-22.546-38.848-10.035-16.101-2.654-9.655c-.935-3.968-1.617-7.304-1.617-11.374l11.652-15.823 6.445-2.073 15.545 2.073 6.547 5.687 9.655 22.092 15.646 34.78 24.265 47.291 7.103 14.028 3.791 12.992 1.416 3.968 2.449-.001v-2.275l1.997-26.641 3.69-32.707 3.589-42.084 1.239-11.854 5.863-14.206 11.652-7.683 9.099 4.348 7.482 10.716-1.036 6.926-4.449 28.915-8.72 45.294-5.687 30.331h3.313l3.792-3.791 15.342-20.372 25.782-32.227 11.374-12.789 13.27-14.129 8.517-6.724 16.1-.001 11.854 17.617-5.307 18.199-16.581 21.029-13.75 17.819-19.716 26.54-12.309 21.231 1.138 1.694 2.932-.278 44.536-9.479 24.062-4.347 28.714-4.928 12.992 6.066 1.416 6.167-5.106 12.613-30.71 7.583-36.018 7.204-53.636 12.689-.657.48.758.935 24.164 2.275 10.337.556h25.301l47.114 3.514 12.309 8.139 7.381 9.959-1.238 7.583-18.957 9.655-25.579-6.066-59.702-14.205-20.474-5.106-2.83-.001v1.694l17.061 16.682 31.266 28.233 39.152 36.397 1.997 8.999-5.03 7.102-5.307-.758-34.401-25.883-13.27-11.651-30.053-25.302-1.996-.001v2.654l6.926 10.136 36.574 54.975 1.895 16.859-2.653 5.485-9.479 3.311-10.414-1.895-21.408-30.054-22.092-33.844-17.819-30.331-2.173 1.238-10.515 113.261-4.929 5.788-11.374 4.348-9.478-7.204-5.03-11.652 5.03-23.027 6.066-30.052 4.928-23.886 4.449-29.674 2.654-9.858-.177-.657-2.173.278-22.37 30.71-34.021 45.977-26.919 28.815-6.445 2.553-11.173-5.789 1.037-10.337 6.243-9.2 37.257-47.392 22.47-29.371 14.508-16.961-.101-2.451h-.859l-98.954 64.251-17.618 2.275-7.583-7.103.936-11.652 3.589-3.791 29.749-20.474-.101.102.024.101z" />
            </svg>
          ) : (
            <span className={`h-[0.5em] w-[0.5em] rounded-full flex-shrink-0 ${isStopped ? 'bg-border' : 'bg-status-running'}`} />
          )}
          {editing ? (
            <input
              ref={inputRef}
              type="text"
              value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); commitRename() }
                if (e.key === 'Escape') { e.preventDefault(); setEditing(false) }
              }}
              className="nodrag bg-border border border-accent rounded px-[0.25em] py-0 text-[0.75em] font-semibold text-theme-primary outline-none max-w-[8.75em]"
            />
          ) : (
            <span
              className="text-[0.75em] font-semibold text-theme-primary flex-shrink-0"
              onDoubleClick={() => { setEditValue(terminal.label); setEditing(true) }}
              title="Double-click to rename"
            >
              {terminal.label}
            </span>
          )}
          <span className="text-[0.625em] text-theme-muted truncate min-w-0">
            {terminal.cwd.split('/').pop()}
          </span>
        </div>
        <div className="flex items-center gap-[0.25em] nodrag flex-shrink-0">
          <FontScaleControl nodeId={id} />
          <button
            onClick={() => useOrbiterStore.getState().zoomToNode(id)}
            className="rounded p-[0.25em] text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
            title="Zoom to fit"
            aria-label="Zoom to fit"
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-[0.875em] h-[0.875em]" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="8" cy="8" r="6" />
              <circle cx="8" cy="8" r="2.5" />
              <path d="M8 2v1.5M8 12.5V14M2 8h1.5M12.5 8H14" />
            </svg>
          </button>
          <button
            onClick={() => setCollapsed()}
            className="rounded p-[0.25em] text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
            title={collapsed ? 'Expand' : 'Collapse'}
            aria-label={collapsed ? 'Expand' : 'Collapse'}
          >
            <ChevronIcon collapsed={collapsed} className="w-[0.875em] h-[0.875em]" />
          </button>
          <button
            onClick={() => useOrbiterStore.getState().dismissTerminal(id)}
            className="rounded px-[0.375em] py-[0.125em] text-[0.625em] text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
            aria-label="Close"
          >
            &#10005;
          </button>
        </div>
      </div>

      <div style={{ height: collapsed ? 0 : 'calc(100% - 2.3125em)', overflow: 'hidden' }}>
        {terminal.isTutorial ? (
          <div className="flex flex-col h-full bg-surface-terminal p-[0.75em] font-mono text-[0.75em] text-theme-secondary overflow-hidden">
            <div className="text-status-running/70">user@dev:~/my-web-app$<span className="text-theme-tertiary"> npm run dev</span></div>
            <div className="mt-[0.25em] text-theme-muted">&#9656; Starting development server...</div>
            <div className="text-theme-muted">&#9656; Local: http://localhost:3000</div>
            <div className="text-theme-muted">&#9656; Ready in 1.2s</div>
            <div className="mt-[0.5em] text-status-running/70">user@dev:~/my-web-app$<span className="animate-pulse text-theme-tertiary"> &#9608;</span></div>
          </div>
        ) : inFocusMode ? (
          <div className="flex items-center justify-center h-full text-theme-faint text-[0.75em]">
            Viewing in Focus Mode
          </div>
        ) : (
          <TerminalContent
            ptyId={terminal.ptyId}
            status={terminal.status}
            scrollback={terminal.scrollback}
            zoom={scale}
          />
        )}
      </div>

      {!collapsed && <ResizeGrip onMouseDown={onResizeStart} />}
    </div>
  )
}
