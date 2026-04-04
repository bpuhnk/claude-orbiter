import { useState, useCallback, useRef, useEffect } from 'react'
import { type NodeProps } from '@xyflow/react'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { useResizable } from '../../hooks/useResizable'
import { CardHandles } from './CardHandles'
import { ResizeGrip } from './ResizeGrip'
import { FontScaleControl, useNodeZoom } from './FontScaleControl'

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

export function DevToolsCard({ id }: NodeProps) {
  const devtools = useOrbiterStore((s) => s.devtools[id])
  const [collapsed, setCollapsed] = useState(false)
  const [attached, setAttached] = useState(false)
  const webviewRef = useRef<Electron.WebviewTag>(null)

  const onResizeEnd = useCallback((s: { width: number; height: number }) => useOrbiterStore.getState().updateNodeSize(id, s), [id])
  const { size, onResizeStart } = useResizable({ defaultWidth: 700, defaultHeight: 500, initialSize: devtools?.size, onResizeEnd })

  const zoom = useNodeZoom(id)

  // Attach DevTools once webview is ready
  useEffect(() => {
    if (!devtools || attached) return undefined

    const wv = webviewRef.current
    if (!wv) return undefined

    const handleDomReady = async () => {
      try {
        const devtoolsWebContentsId = wv.getWebContentsId()
        const result = await window.api.devtoolsAttach(
          devtools.browserWebContentsId,
          devtoolsWebContentsId
        )
        if (result.success) {
          setAttached(true)
        } else {
          console.error('[DevTools] Failed to attach:', result.error)
        }
      } catch (err) {
        console.error('[DevTools] Attach error:', err)
      }
    }

    wv.addEventListener('dom-ready', handleDomReady)
    return () => wv.removeEventListener('dom-ready', handleDomReady)
  }, [devtools, attached])

  // Detach on unmount
  const browserWcId = devtools?.browserWebContentsId
  useEffect(() => {
    if (!browserWcId) return
    return () => {
      window.api.devtoolsDetach(browserWcId).catch(() => {})
    }
  }, [browserWcId])

  if (!devtools) return null

  return (
    <div
      role="region"
      aria-label={`DevTools: ${devtools.label}`}
      className="relative rounded-xl border border-border bg-surface-terminal shadow-2xl shadow-black/30"
      style={{ width: size.width / zoom, height: collapsed ? 'auto' : size.height / zoom, zoom }}
    >
      <CardHandles />

      {/* Header */}
      <div className="drag-handle__devtools flex items-center justify-between border-b border-border px-3 py-2 cursor-grab active:cursor-grabbing">
        <div className="flex items-center gap-2 min-w-0">
          <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5 flex-shrink-0 text-accent" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
            <rect x="2" y="2" width="12" height="12" rx="1.5" />
            <path d="M5 6l2 2-2 2M8 10h3" />
          </svg>
          <span className="text-xs font-semibold text-theme-primary truncate">
            {devtools.label}
          </span>
          {!attached && (
            <span className="text-[9px] text-status-warning animate-pulse">Connecting...</span>
          )}
        </div>
        <div className="flex items-center gap-1 nodrag flex-shrink-0">
          <FontScaleControl nodeId={id} />
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="rounded p-1 text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
            title={collapsed ? 'Expand' : 'Collapse'}
          >
            <ChevronIcon collapsed={collapsed} className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => useOrbiterStore.getState().dismissDevTools(id)}
            className="rounded px-1.5 py-0.5 text-[10px] text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
            aria-label="Close"
          >
            &#10005;
          </button>
        </div>
      </div>

      {/* DevTools webview */}
      {!collapsed && (
        <div className="nodrag nowheel" style={{ height: 'calc(100% - 37px)' }}>
          <webview
            ref={webviewRef as any}
            src="about:blank"
            className="w-full h-full"
            style={{ display: 'inline-flex' }}
          />
        </div>
      )}

      {!collapsed && <ResizeGrip onMouseDown={onResizeStart} />}
    </div>
  )
}
