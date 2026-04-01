import { useState, useCallback, useRef, useEffect } from 'react'
import { type NodeProps } from '@xyflow/react'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { useResizable } from '../../hooks/useResizable'
import { CardHandles } from './CardHandles'
import { ResizeGrip } from './ResizeGrip'
import { FontScaleControl, useNodeZoom } from './FontScaleControl'

function isLocalhostUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return u.hostname === 'localhost' || u.hostname === '127.0.0.1'
  } catch {
    return false
  }
}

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

export function BrowserCard({ id }: NodeProps) {
  const browser = useOrbiterStore((s) => s.browsers[id])
  const [collapsed, setCollapsed] = useState(false)
  const [editing, setEditing] = useState(false)
  const [editValue, setEditValue] = useState('')
  const [urlInput, setUrlInput] = useState('')
  const [urlBarVisible, setUrlBarVisible] = useState(false)
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [urlError, setUrlError] = useState('')
  const labelInputRef = useRef<HTMLInputElement>(null)
  const urlInputRef = useRef<HTMLInputElement>(null)
  const iframeRef = useRef<HTMLIFrameElement>(null)

  const onResizeEnd = useCallback((s: { width: number; height: number }) => useOrbiterStore.getState().updateNodeSize(id, s), [id])
  const { size, onResizeStart } = useResizable({ defaultWidth: 640, defaultHeight: 480, initialSize: browser?.size, onResizeEnd })

  useEffect(() => {
    if (editing) { labelInputRef.current?.focus(); labelInputRef.current?.select() }
  }, [editing])

  useEffect(() => {
    if (urlBarVisible) { urlInputRef.current?.focus(); urlInputRef.current?.select() }
  }, [urlBarVisible])

  // Reset load state when URL changes
  useEffect(() => {
    if (browser?.url) {
      setLoadState('loading')
      setUrlError('')
    }
  }, [browser?.url])

  const commitRename = () => {
    const trimmed = editValue.trim()
    setEditing(false)
    if (trimmed && trimmed !== browser?.label) {
      useOrbiterStore.getState().renameNode(id, trimmed)
    }
  }

  const navigateTo = (url: string) => {
    if (!isLocalhostUrl(url)) {
      setUrlError('Only localhost URLs are allowed')
      return
    }
    setUrlError('')
    setUrlBarVisible(false)
    useOrbiterStore.getState().updateBrowserUrl(id, url)
  }

  const handleRefresh = () => {
    setLoadState('loading')
    if (iframeRef.current) {
      iframeRef.current.src = browser.url
    }
  }

  const zoom = useNodeZoom(id)

  if (!browser) return null

  return (
    <div
      role="region"
      aria-label={`Browser: ${browser.label}`}
      className="relative rounded-xl border border-border bg-surface-terminal shadow-2xl shadow-black/30"
      data-theme-type="dark"
      style={{ width: size.width / zoom, height: collapsed ? 'auto' : size.height / zoom, zoom }}
    >
      <CardHandles />

      {/* Header */}
      <div className="drag-handle__browser flex items-center justify-between border-b border-border px-3 py-2 cursor-grab active:cursor-grabbing">
        <div className="flex items-center gap-2 min-w-0">
          {/* Globe icon */}
          <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5 flex-shrink-0 text-accent-info" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="8" cy="8" r="6.5" />
            <path d="M1.5 8h13M8 1.5c-2 2.5-2 9.5 0 13M8 1.5c2 2.5 2 9.5 0 13" />
          </svg>
          {editing ? (
            <input
              ref={labelInputRef}
              type="text"
              value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); commitRename() }
                if (e.key === 'Escape') { e.preventDefault(); setEditing(false) }
              }}
              className="nodrag bg-border border border-accent rounded px-1 py-0 text-xs font-semibold text-theme-primary outline-none max-w-[140px]"
            />
          ) : (
            <span
              className="text-xs font-semibold text-theme-primary flex-shrink-0"
              onDoubleClick={() => { setEditValue(browser.label); setEditing(true) }}
              title="Double-click to rename"
            >
              {browser.label}
            </span>
          )}
          <button
            onClick={() => { setUrlInput(browser.url); setUrlBarVisible(!urlBarVisible) }}
            className="nodrag text-[10px] text-theme-muted hover:text-theme-tertiary truncate min-w-0 transition"
            title="Click to edit URL"
          >
            {browser.url.replace(/^https?:\/\//, '')}
          </button>
        </div>
        <div className="flex items-center gap-1 nodrag flex-shrink-0">
          <FontScaleControl nodeId={id} />
          {/* Refresh */}
          <button
            onClick={handleRefresh}
            className="rounded p-1 text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
            title="Refresh"
            aria-label="Refresh"
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-3 h-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M13.5 8a5.5 5.5 0 0 1-9.8 3.4" />
              <path d="M2.5 8a5.5 5.5 0 0 1 9.8-3.4" />
              <path d="M12.3 2v2.6h-2.6" />
              <path d="M3.7 14v-2.6h2.6" />
            </svg>
          </button>
          {/* Open External */}
          <button
            onClick={() => window.open(browser.url)}
            className="rounded p-1 text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
            title="Open in external browser"
            aria-label="Open in external browser"
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-3 h-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 9v4a1 1 0 01-1 1H3a1 1 0 01-1-1V5a1 1 0 011-1h4" />
              <path d="M9 2h5v5" />
              <path d="M6 10L14 2" />
            </svg>
          </button>
          {/* Zoom to fit */}
          <button
            onClick={() => useOrbiterStore.getState().zoomToNode(id)}
            className="rounded p-1 text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
            title="Zoom to fit"
            aria-label="Zoom to fit"
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="8" cy="8" r="6" />
              <circle cx="8" cy="8" r="2.5" />
              <path d="M8 2v1.5M8 12.5V14M2 8h1.5M12.5 8H14" />
            </svg>
          </button>
          {/* Collapse */}
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="rounded p-1 text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
            title={collapsed ? 'Expand' : 'Collapse'}
            aria-label={collapsed ? 'Expand' : 'Collapse'}
          >
            <ChevronIcon collapsed={collapsed} className="w-3.5 h-3.5" />
          </button>
          {/* Dismiss */}
          <button
            onClick={() => useOrbiterStore.getState().dismissBrowser(id)}
            className="rounded px-1.5 py-0.5 text-[10px] text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
            aria-label="Close"
          >
            &#10005;
          </button>
        </div>
      </div>

      {/* URL bar (toggled) */}
      {urlBarVisible && !collapsed && (
        <div className="nodrag border-b border-border px-2 py-1.5 flex items-center gap-1.5">
          <input
            ref={urlInputRef}
            type="text"
            value={urlInput}
            onChange={(e) => { setUrlInput(e.target.value); setUrlError('') }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') navigateTo(urlInput)
              if (e.key === 'Escape') setUrlBarVisible(false)
            }}
            placeholder="http://localhost:3000"
            className="flex-1 bg-border-subtle border border-border rounded px-2 py-0.5 text-[11px] text-theme-secondary outline-none focus:border-accent"
          />
          <button
            onClick={() => navigateTo(urlInput)}
            className="text-[10px] text-accent-muted hover:text-accent px-1.5 py-0.5 rounded hover:bg-accent/10 transition"
          >
            Go
          </button>
          {urlError && (
            <span className="text-[9px] text-red-400">{urlError}</span>
          )}
        </div>
      )}

      {/* Body */}
      {!collapsed && (
        <div className="nodrag nowheel relative" style={{ height: urlBarVisible ? 'calc(100% - 73px)' : 'calc(100% - 37px)' }}>
          {browser.isTutorial ? (
            <div className="flex flex-col items-center justify-center h-full bg-white text-gray-500">
              <div className="w-full max-w-[400px] px-6">
                <div className="flex items-center gap-2 mb-4 pb-2 border-b border-gray-200">
                  <div className="w-2 h-2 rounded-full bg-status-running" />
                  <span className="text-xs text-gray-400">localhost:3000</span>
                </div>
                <div className="text-2xl font-bold text-gray-800 mb-2">My Web App</div>
                <div className="text-sm text-gray-400 mb-4">Welcome to the development preview</div>
                <div className="flex gap-2">
                  <div className="h-8 w-20 rounded bg-accent-info/20" />
                  <div className="h-8 w-20 rounded bg-gray-200" />
                </div>
                <div className="mt-6 space-y-2">
                  <div className="h-3 w-full rounded bg-gray-100" />
                  <div className="h-3 w-3/4 rounded bg-gray-100" />
                  <div className="h-3 w-1/2 rounded bg-gray-100" />
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Loading overlay */}
              {loadState === 'loading' && (
                <div className="absolute inset-0 z-10 flex items-center justify-center bg-surface-terminal">
                  <div className="text-center">
                    <div className="flex gap-[3px] justify-center mb-2">
                      <span className="inline-block w-1.5 h-1.5 rounded-full bg-accent-info/60 animate-bounce" style={{ animationDelay: '0ms' }} />
                      <span className="inline-block w-1.5 h-1.5 rounded-full bg-accent-info/60 animate-bounce" style={{ animationDelay: '150ms' }} />
                      <span className="inline-block w-1.5 h-1.5 rounded-full bg-accent-info/60 animate-bounce" style={{ animationDelay: '300ms' }} />
                    </div>
                    <span className="text-[11px] text-theme-muted">Loading...</span>
                  </div>
                </div>
              )}

              <iframe
                ref={iframeRef}
                src={browser.url}
                sandbox="allow-scripts allow-forms allow-popups"
                className="w-full h-full border-0 bg-white"
                onLoad={() => setLoadState('ready')}
                onError={() => setLoadState('error')}
              />
            </>
          )}
        </div>
      )}

      {!collapsed && <ResizeGrip onMouseDown={onResizeStart} />}
    </div>
  )
}
