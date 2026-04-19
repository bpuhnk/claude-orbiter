// ─── DockedEditorPanel ───
// Renders a docked editor as a side panel inside a GroupCard or standalone ProjectCard.
// Has two states: expanded (tabs + Monaco + status bar) and collapsed (thin vertical strip).

import { useState, useCallback, useRef, useEffect } from 'react'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { EditorContent } from './EditorCard'
import { useNodeScale } from './FontScaleControl'
import type { EditorState, EditorTab } from '../../../shared/types'

// ─── Collapsed indicator (thin vertical strip) ───

function CollapsedStrip({ editor, side }: { editor: EditorState; side: 'left' | 'right' }) {
  const activeTab = editor.tabs[editor.activeTabIndex]
  const fileName = activeTab?.fileName || 'Editor'

  return (
    <div
      className="flex flex-col items-center py-2 bg-surface-elevated cursor-pointer hover:bg-border-subtle transition select-none"
      style={{
        width: 32,
        borderLeft: side === 'right' ? '1px solid var(--border-subtle)' : undefined,
        borderRight: side === 'left' ? '1px solid var(--border-subtle)' : undefined,
      }}
      onClick={() => useOrbiterStore.getState().toggleDockedEditorCollapse(editor.id)}
      title={`Expand editor: ${fileName}`}
    >
      {/* Expand arrow */}
      <svg
        viewBox="0 0 16 16"
        fill="none"
        className="w-3 h-3 text-theme-muted mb-2 flex-shrink-0"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {side === 'right'
          ? <path d="M10 4l-4 4 4 4" />
          : <path d="M6 4l4 4-4 4" />
        }
      </svg>

      {/* Rotated filename */}
      <span
        className="text-[10px] text-theme-muted truncate"
        style={{
          writingMode: 'vertical-rl',
          textOrientation: 'mixed',
          maxHeight: '100%',
        }}
      >
        {fileName}
      </span>

      {/* Dirty indicator */}
      {editor.tabs.some((t) => t.isDirty) && (
        <span className="w-1.5 h-1.5 rounded-full bg-accent mt-2 flex-shrink-0" />
      )}
    </div>
  )
}

// ─── Vertical drag separator ───

function VerticalSeparator({ editorId, side }: { editorId: string; side: 'left' | 'right' }) {
  const dragging = useRef(false)
  const startX = useRef(0)
  const startWidth = useRef(0)

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    dragging.current = true
    startX.current = e.clientX
    const editor = useOrbiterStore.getState().editors[editorId]
    startWidth.current = editor?.dockedTo?.width || 400

    // Disable iframe pointer events during resize
    document.querySelectorAll('iframe, webview').forEach((el) => {
      ;(el as HTMLElement).style.pointerEvents = 'none'
    })

    const handleMouseMove = (ev: MouseEvent) => {
      if (!dragging.current) return
      const dx = ev.clientX - startX.current
      // If editor is on the right, dragging left increases width; on the left, dragging right increases
      const newWidth = side === 'right'
        ? startWidth.current - dx
        : startWidth.current + dx
      useOrbiterStore.getState().setDockedEditorWidth(editorId, newWidth)
    }

    const handleMouseUp = () => {
      dragging.current = false
      document.querySelectorAll('iframe, webview').forEach((el) => {
        ;(el as HTMLElement).style.pointerEvents = ''
      })
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
    }

    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)
  }, [editorId, side])

  // 10px hit area centered over a 2px visible line so it's easy to grab
  return (
    <div
      className="nodrag group relative flex-shrink-0"
      style={{ width: 10, cursor: 'col-resize' }}
      onMouseDown={handleMouseDown}
      title="Drag to resize"
    >
      <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[2px] bg-border-subtle group-hover:bg-accent/70 group-active:bg-accent transition" />
    </div>
  )
}

// ─── Tab context menu (simplified for docked panel) ───

function DockedTabContextMenu({ x, y, tab, tabIndex, editorId, totalTabs, onClose }: {
  x: number; y: number; tab: EditorTab; tabIndex: number; editorId: string; totalTabs: number; onClose: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    document.addEventListener('mousedown', handler, true)
    return () => document.removeEventListener('mousedown', handler, true)
  }, [onClose])

  return (
    <div
      ref={ref}
      className="fixed z-[100] min-w-[160px] rounded-lg border border-border bg-surface-elevated shadow-xl py-1 text-xs"
      style={{ left: x, top: y }}
    >
      <button
        onClick={() => { useOrbiterStore.getState().closeEditorTab(editorId, tabIndex); onClose() }}
        className="w-full px-3 py-1.5 text-left text-theme-tertiary hover:bg-border transition"
      >
        Close
      </button>
      {totalTabs > 1 && (
        <button
          onClick={() => {
            const ed = useOrbiterStore.getState().editors[editorId]
            if (!ed) return
            for (let i = ed.tabs.length - 1; i >= 0; i--) {
              if (i !== tabIndex) useOrbiterStore.getState().closeEditorTab(editorId, i > tabIndex ? i : i)
            }
            onClose()
          }}
          className="w-full px-3 py-1.5 text-left text-theme-tertiary hover:bg-border transition"
        >
          Close Others
        </button>
      )}
      <div className="my-1 border-t border-border-subtle" />
      <button
        onClick={() => { navigator.clipboard.writeText(tab.filePath); onClose() }}
        className="w-full px-3 py-1.5 text-left text-theme-tertiary hover:bg-border transition"
      >
        Copy Path
      </button>
    </div>
  )
}

// ─── Main DockedEditorPanel ───

export function DockedEditorPanel({ editor, side, hostNodeId }: {
  editor: EditorState
  side: 'left' | 'right'
  hostNodeId: string
}) {
  const [tabContextMenu, setTabContextMenu] = useState<{ x: number; y: number; tabIndex: number; tab: EditorTab } | null>(null)
  const scale = useNodeScale(hostNodeId)

  const onDirtyChange = useCallback((filePath: string, dirty: boolean) => {
    useOrbiterStore.getState().markEditorDirty(editor.id, filePath, dirty)
  }, [editor.id])

  if (!editor.dockedTo) return null

  // Collapsed state
  if (editor.dockedTo.collapsed) {
    return <CollapsedStrip editor={editor} side={side} />
  }

  // Expanded state
  return (
    <>
      {/* Separator on inner edge */}
      {side === 'right' && <VerticalSeparator editorId={editor.id} side={side} />}

      <div
        className="flex flex-col overflow-hidden"
        style={{ width: editor.dockedTo.width, fontSize: `${16 * scale}px` }}
      >
        {/* Editor tab bar */}
        <div className="flex items-center border-b border-border min-h-[2em]">
          <div className="flex-1 flex items-center min-w-0 overflow-x-auto scrollbar-none">
            {editor.tabs.map((tab, i) => (
              <div
                key={tab.filePath + (tab.isPreview ? '-preview' : '')}
                className={`nodrag group/tab flex items-center gap-[0.25em] px-[0.75em] py-[0.375em] text-[0.6875em] cursor-pointer border-r border-border-subtle min-w-0 flex-shrink-0 transition ${
                  i === editor.activeTabIndex
                    ? 'bg-surface-card text-theme-primary border-b-2 border-b-accent'
                    : 'bg-transparent text-theme-muted hover:text-theme-tertiary hover:bg-border-subtle'
                }`}
                onClick={() => useOrbiterStore.getState().setActiveTab(editor.id, i)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  setTabContextMenu({ x: e.clientX, y: e.clientY, tabIndex: i, tab })
                }}
              >
                {tab.isPreview && <span className="text-[0.5625em] text-accent flex-shrink-0">Preview</span>}
                {tab.isDirty && (
                  <span className="w-[0.375em] h-[0.375em] rounded-full bg-accent flex-shrink-0" />
                )}
                <span className="truncate max-w-[7.5em]">{tab.fileName}</span>
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    useOrbiterStore.getState().closeEditorTab(editor.id, i)
                  }}
                  className="ml-[0.125em] opacity-0 group-hover/tab:opacity-100 text-theme-muted hover:text-theme-secondary transition flex-shrink-0"
                  aria-label={`Close ${tab.fileName}`}
                >
                  &#10005;
                </button>
              </div>
            ))}
          </div>

          {/* Panel actions */}
          <div className="flex items-center gap-[0.25em] nodrag flex-shrink-0 px-[0.375em]">
            <button
              onClick={() => useOrbiterStore.getState().toggleDockedEditorCollapse(editor.id)}
              className="rounded p-[0.25em] text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
              title="Collapse editor"
              aria-label="Collapse editor"
            >
              <svg viewBox="0 0 16 16" fill="none" className="w-[0.875em] h-[0.875em]" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                {side === 'right'
                  ? <path d="M6 4l4 4-4 4" />
                  : <path d="M10 4l-4 4 4 4" />
                }
              </svg>
            </button>
            <button
              onClick={() => useOrbiterStore.getState().undockEditor(editor.id)}
              className="rounded p-[0.25em] text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
              title="Detach editor"
              aria-label="Detach editor"
            >
              <svg viewBox="0 0 16 16" fill="none" className="w-[0.875em] h-[0.875em]" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M8 2l2 2-2 2M4 10l-2-2 2-2" />
              </svg>
            </button>
          </div>
        </div>

        {/* Editor content (Monaco / image / markdown) */}
        <EditorContent
          editorId={editor.id}
          tabs={editor.tabs}
          activeTabIndex={editor.activeTabIndex}
          onDirtyChange={onDirtyChange}
          scale={scale}
        />
      </div>

      {side === 'left' && <VerticalSeparator editorId={editor.id} side={side} />}

      {/* Tab context menu */}
      {tabContextMenu && (
        <DockedTabContextMenu
          x={tabContextMenu.x}
          y={tabContextMenu.y}
          tab={tabContextMenu.tab}
          tabIndex={tabContextMenu.tabIndex}
          editorId={editor.id}
          totalTabs={editor.tabs.length}
          onClose={() => setTabContextMenu(null)}
        />
      )}
    </>
  )
}
