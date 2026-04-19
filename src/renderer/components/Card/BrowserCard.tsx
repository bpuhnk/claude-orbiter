import { useState, useCallback, useRef, useEffect, useMemo } from 'react'
import { type NodeProps } from '@xyflow/react'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { useResizable } from '../../hooks/useResizable'
import { CardHandles } from './CardHandles'
import { ResizeGrip } from './ResizeGrip'
import { FontScaleControl, useNodeScale } from './FontScaleControl'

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
  const collapsed = browser?.collapsed ?? false
  const toggleCollapse = useOrbiterStore((s) => s.toggleCardCollapse)
  const [editing, setEditing] = useState(false)
  const [editValue, setEditValue] = useState('')
  const [urlInput, setUrlInput] = useState('')
  const [urlBarVisible, setUrlBarVisible] = useState(false)
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [urlError, setUrlError] = useState('')
  const labelInputRef = useRef<HTMLInputElement>(null)
  const urlInputRef = useRef<HTMLInputElement>(null)
  const webviewRef = useRef<Electron.WebviewTag>(null)
  const retryCount = useRef(0)
  const [webContentsId, setWebContentsId] = useState<number | null>(null)
  const [viewportOpen, setViewportOpen] = useState(false)
  const [customW, setCustomW] = useState('')
  const [customH, setCustomH] = useState('')
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait')
  const viewportRef = useRef<HTMLDivElement>(null)

  const onResizeEnd = useCallback((s: { width: number; height: number }) => useOrbiterStore.getState().updateNodeSize(id, s), [id])
  const { size, onResizeStart, setSize } = useResizable({ defaultWidth: 640, defaultHeight: 480, initialSize: browser?.size, onResizeEnd })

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

  // Viewport presets
  const BUILT_IN_PRESETS = useMemo(() => [
    { name: 'iPhone SE', w: 375, h: 667, icon: '\ud83d\udcf1' },
    { name: 'iPhone 14', w: 390, h: 844, icon: '\ud83d\udcf1' },
    { name: 'iPad', w: 768, h: 1024, icon: '\ud83d\udcf1' },
    { name: 'iPad Pro', w: 1024, h: 1366, icon: '\ud83d\udcf1' },
    { name: 'Laptop', w: 1280, h: 800, icon: '\ud83d\udcbb' },
    { name: 'Desktop', w: 1920, h: 1080, icon: '\ud83d\udda5\ufe0f' },
    { name: 'Ultrawide', w: 2560, h: 1080, icon: '\ud83d\udda5\ufe0f' },
  ], [])

  const [customPresets, setCustomPresets] = useState<Array<{ name: string; w: number; h: number }>>(() => {
    try {
      const saved = localStorage.getItem('orbiter:browser-custom-presets')
      return saved ? JSON.parse(saved) : []
    } catch { return [] }
  })

  const saveCustomPreset = (name: string, w: number, h: number) => {
    const next = [...customPresets, { name, w, h }]
    setCustomPresets(next)
    localStorage.setItem('orbiter:browser-custom-presets', JSON.stringify(next))
  }

  const deleteCustomPreset = (name: string) => {
    const next = customPresets.filter((p) => p.name !== name)
    setCustomPresets(next)
    localStorage.setItem('orbiter:browser-custom-presets', JSON.stringify(next))
  }

  const applyViewport = (w: number, h: number) => {
    const finalW = orientation === 'landscape' ? Math.max(w, h) : Math.min(w, h)
    const finalH = orientation === 'landscape' ? Math.min(w, h) : Math.max(w, h)
    const headerOffset = urlBarVisible ? 73 : 37
    setSize({ width: finalW, height: finalH + headerOffset })
    setViewportOpen(false)
  }

  // Close viewport picker on outside click
  useEffect(() => {
    if (!viewportOpen) return
    const handler = (e: MouseEvent) => {
      if (viewportRef.current && !viewportRef.current.contains(e.target as Node)) setViewportOpen(false)
    }
    document.addEventListener('mousedown', handler, true)
    return () => document.removeEventListener('mousedown', handler, true)
  }, [viewportOpen])

  const handleRefresh = () => {
    setLoadState('loading')
    if (webviewRef.current) {
      webviewRef.current.reload()
    }
  }

  const handleOpenDevTools = () => {
    if (!webContentsId) return
    const store = useOrbiterStore.getState()
    const projId = browser.parentProjectId
    if (projId) {
      store.openDevTools(id, webContentsId)
    }
  }

  // Attach webview event listeners
  useEffect(() => {
    const wv = webviewRef.current
    if (!wv) return

    const onDidFinishLoad = () => {
      setLoadState('ready')
      retryCount.current = 0
    }
    const onDidFailLoad = (_e: Event) => {
      if (retryCount.current < 5) {
        retryCount.current++
        setLoadState('loading')
        setTimeout(() => wv.reload(), 2000)
      } else {
        setLoadState('error')
      }
    }
    const onDomReady = () => {
      try {
        setWebContentsId(wv.getWebContentsId())
      } catch { /* not available yet */ }
      // Prevent webview from stealing focus on load (especially during session restore)
      wv.blur()
    }

    wv.addEventListener('did-finish-load', onDidFinishLoad)
    wv.addEventListener('did-fail-load', onDidFailLoad)
    wv.addEventListener('dom-ready', onDomReady)

    return () => {
      wv.removeEventListener('did-finish-load', onDidFinishLoad)
      wv.removeEventListener('did-fail-load', onDidFailLoad)
      wv.removeEventListener('dom-ready', onDomReady)
    }
  }, [browser?.url])

  const scale = useNodeScale(id)

  if (!browser) return null

  return (
    <div
      role="region"
      aria-label={`Browser: ${browser.label}`}
      className="relative rounded-xl border border-border bg-surface-terminal shadow-2xl shadow-black/30"
      data-theme-type="dark"
      style={{ width: size.width, height: collapsed ? 'auto' : size.height, fontSize: `${16 * scale}px` }}
    >
      <CardHandles />

      {/* Header */}
      <div className="drag-handle__browser flex items-center justify-between border-b border-border px-[0.75em] py-[0.5em] cursor-grab active:cursor-grabbing">
        <div className="flex items-center gap-[0.5em] min-w-0">
          {/* Globe icon */}
          <svg viewBox="0 0 16 16" fill="none" className="w-[0.875em] h-[0.875em] flex-shrink-0 text-accent-info" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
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
              className="nodrag bg-border border border-accent rounded px-[0.25em] py-0 text-[0.75em] font-semibold text-theme-primary outline-none max-w-[8.75em]"
            />
          ) : (
            <span
              className="text-[0.75em] font-semibold text-theme-primary flex-shrink-0"
              onDoubleClick={() => { setEditValue(browser.label); setEditing(true) }}
              title="Double-click to rename"
            >
              {browser.label}
            </span>
          )}
          <button
            onClick={() => { setUrlInput(browser.url); setUrlBarVisible(!urlBarVisible) }}
            className="nodrag text-[0.625em] text-theme-muted hover:text-theme-tertiary truncate min-w-0 transition"
            title="Click to edit URL"
          >
            {browser.url.replace(/^https?:\/\//, '')}
          </button>
        </div>
        <div className="flex items-center gap-[0.25em] nodrag flex-shrink-0">
          {/* Viewport size indicator + picker */}
          <button
            onClick={() => setViewportOpen(!viewportOpen)}
            className={`rounded px-[0.375em] py-[0.125em] text-[0.5625em] font-mono transition ${
              viewportOpen ? 'bg-accent-subtle text-accent' : 'text-theme-muted hover:text-theme-tertiary hover:bg-border'
            }`}
            title="Viewport size"
          >
            {Math.round(size.width)}x{Math.round(size.height - (urlBarVisible ? 73 : 37))}
          </button>
          {/* Orientation toggle */}
          <button
            onClick={() => {
              const next = orientation === 'portrait' ? 'landscape' : 'portrait'
              setOrientation(next)
              // Swap current dimensions
              const bodyH = size.height - (urlBarVisible ? 73 : 37)
              applyViewport(bodyH, size.width) // swap w/h
            }}
            className="rounded p-[0.25em] text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
            title={`Rotate (${orientation})`}
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-[0.75em] h-[0.75em]" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2 10V6a2 2 0 012-2h8a2 2 0 012 2v4a2 2 0 01-2 2H4a2 2 0 01-2-2z" />
              <path d="M13 7l-2-2 2-2" />
            </svg>
          </button>
          <FontScaleControl nodeId={id} />
          {/* Refresh */}
          <button
            onClick={handleRefresh}
            className="rounded p-[0.25em] text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
            title="Refresh"
            aria-label="Refresh"
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-[0.75em] h-[0.75em]" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M13.5 8a5.5 5.5 0 0 1-9.8 3.4" />
              <path d="M2.5 8a5.5 5.5 0 0 1 9.8-3.4" />
              <path d="M12.3 2v2.6h-2.6" />
              <path d="M3.7 14v-2.6h2.6" />
            </svg>
          </button>
          {/* DevTools */}
          {webContentsId && (
            <button
              onClick={handleOpenDevTools}
              className="rounded p-[0.25em] text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
              title="Open DevTools"
              aria-label="Open DevTools"
            >
              <svg viewBox="0 0 16 16" fill="none" className="w-[0.75em] h-[0.75em]" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2" y="2" width="12" height="12" rx="1.5" />
                <path d="M5 6l2 2-2 2M8 10h3" />
              </svg>
            </button>
          )}
          {/* Open External */}
          <button
            onClick={() => window.open(browser.url)}
            className="rounded p-[0.25em] text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
            title="Open in external browser"
            aria-label="Open in external browser"
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-[0.75em] h-[0.75em]" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 9v4a1 1 0 01-1 1H3a1 1 0 01-1-1V5a1 1 0 011-1h4" />
              <path d="M9 2h5v5" />
              <path d="M6 10L14 2" />
            </svg>
          </button>
          {/* Zoom to fit */}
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
          {/* Collapse */}
          <button
            onClick={() => toggleCollapse(id)}
            className="rounded p-[0.25em] text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
            title={collapsed ? 'Expand' : 'Collapse'}
            aria-label={collapsed ? 'Expand' : 'Collapse'}
          >
            <ChevronIcon collapsed={collapsed} className="w-[0.875em] h-[0.875em]" />
          </button>
          {/* Dismiss */}
          <button
            onClick={() => useOrbiterStore.getState().dismissBrowser(id)}
            className="rounded px-[0.375em] py-[0.125em] text-[0.625em] text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
            aria-label="Close"
          >
            &#10005;
          </button>
        </div>
      </div>

      {/* URL bar (toggled) */}
      {urlBarVisible && !collapsed && (
        <div className="nodrag border-b border-border px-[0.5em] py-[0.375em] flex items-center gap-[0.375em]">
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
            className="flex-1 bg-border-subtle border border-border rounded px-[0.5em] py-[0.125em] text-[0.6875em] text-theme-secondary outline-none focus:border-accent"
          />
          <button
            onClick={() => navigateTo(urlInput)}
            className="text-[0.625em] text-accent-muted hover:text-accent px-[0.375em] py-[0.125em] rounded hover:bg-accent/10 transition"
          >
            Go
          </button>
          {urlError && (
            <span className="text-[0.5625em] text-red-400">{urlError}</span>
          )}
        </div>
      )}

      {/* Viewport picker dropdown */}
      {viewportOpen && !collapsed && (
        <div
          ref={viewportRef}
          className="nodrag absolute right-2 top-[2.375em] z-[60] w-[14em] rounded-lg border border-border bg-surface-elevated shadow-xl py-[0.25em] text-[0.75em]"
        >
          <div className="px-[0.625em] py-[0.25em] text-[0.5625em] text-theme-faint uppercase tracking-wider">Devices</div>
          {BUILT_IN_PRESETS.map((p) => (
            <button
              key={p.name}
              onClick={() => applyViewport(p.w, p.h)}
              className="w-full px-[0.625em] py-[0.375em] text-left text-theme-secondary hover:bg-border transition flex items-center justify-between"
            >
              <span>{p.icon} {p.name}</span>
              <span className="text-[0.5625em] text-theme-faint font-mono">{p.w}x{p.h}</span>
            </button>
          ))}

          {customPresets.length > 0 && (
            <>
              <div className="my-1 border-t border-border-subtle" />
              <div className="px-[0.625em] py-[0.25em] text-[0.5625em] text-theme-faint uppercase tracking-wider">Custom</div>
              {customPresets.map((p) => (
                <div key={p.name} className="flex items-center group/cp">
                  <button
                    onClick={() => applyViewport(p.w, p.h)}
                    className="flex-1 px-[0.625em] py-[0.375em] text-left text-theme-secondary hover:bg-border transition flex items-center justify-between"
                  >
                    <span>{p.name} <span className="text-theme-faint">(custom)</span></span>
                    <span className="text-[0.5625em] text-theme-faint font-mono">{p.w}x{p.h}</span>
                  </button>
                  <button
                    onClick={() => deleteCustomPreset(p.name)}
                    className="px-[0.375em] text-theme-faint hover:text-status-error opacity-0 group-hover/cp:opacity-100 transition"
                    title="Delete"
                  >
                    x
                  </button>
                </div>
              ))}
            </>
          )}

          <div className="my-1 border-t border-border-subtle" />
          <div className="px-[0.625em] py-[0.375em] space-y-[0.375em]">
            <div className="text-[0.5625em] text-theme-faint uppercase tracking-wider">Custom size</div>
            <div className="flex items-center gap-[0.25em]">
              <input
                type="number"
                value={customW}
                onChange={(e) => setCustomW(e.target.value)}
                placeholder="W"
                className="w-[4em] rounded border border-border bg-surface px-[0.375em] py-[0.125em] text-[0.625em] text-theme-primary outline-none focus:border-accent font-mono"
              />
              <span className="text-theme-faint">x</span>
              <input
                type="number"
                value={customH}
                onChange={(e) => setCustomH(e.target.value)}
                placeholder="H"
                className="w-[4em] rounded border border-border bg-surface px-[0.375em] py-[0.125em] text-[0.625em] text-theme-primary outline-none focus:border-accent font-mono"
              />
              <button
                onClick={() => {
                  const w = parseInt(customW) || 800
                  const h = parseInt(customH) || 600
                  applyViewport(w, h)
                }}
                className="rounded bg-accent px-[0.5em] py-[0.125em] text-[0.625em] text-white hover:bg-accent/80 transition"
              >
                Apply
              </button>
            </div>
            <div className="flex items-center gap-[0.25em]">
              <input
                type="text"
                placeholder="Name to save..."
                id={`custom-name-${id}`}
                className="flex-1 rounded border border-border bg-surface px-[0.375em] py-[0.125em] text-[0.625em] text-theme-primary outline-none focus:border-accent"
              />
              <button
                onClick={() => {
                  const w = parseInt(customW) || 800
                  const h = parseInt(customH) || 600
                  const nameEl = document.getElementById(`custom-name-${id}`) as HTMLInputElement
                  const name = nameEl?.value?.trim() || `${w}x${h}`
                  saveCustomPreset(name, w, h)
                  if (nameEl) nameEl.value = ''
                }}
                disabled={!customW && !customH}
                className="rounded border border-accent text-accent px-[0.5em] py-[0.125em] text-[0.625em] hover:bg-accent-subtle disabled:opacity-30 transition"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Body */}
      {!collapsed && (
        <div className="nodrag nowheel relative" style={{ height: urlBarVisible ? 'calc(100% - 4.5625em)' : 'calc(100% - 2.3125em)' }}>
          {browser.isTutorial ? (
            <div className="flex flex-col items-center justify-center h-full bg-white text-gray-500">
              <div className="w-full max-w-[25em] px-[1.5em]">
                <div className="flex items-center gap-[0.5em] mb-[1em] pb-[0.5em] border-b border-gray-200">
                  <div className="w-[0.5em] h-[0.5em] rounded-full bg-status-running" />
                  <span className="text-[0.75em] text-gray-400">localhost:3000</span>
                </div>
                <div className="text-[1.5em] font-bold text-gray-800 mb-[0.5em]">My Web App</div>
                <div className="text-[0.875em] text-gray-400 mb-[1em]">Welcome to the development preview</div>
                <div className="flex gap-[0.5em]">
                  <div className="h-[2em] w-[5em] rounded bg-accent-info/20" />
                  <div className="h-[2em] w-[5em] rounded bg-gray-200" />
                </div>
                <div className="mt-[1.5em] space-y-[0.5em]">
                  <div className="h-[0.75em] w-full rounded bg-gray-100" />
                  <div className="h-[0.75em] w-3/4 rounded bg-gray-100" />
                  <div className="h-[0.75em] w-1/2 rounded bg-gray-100" />
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Loading overlay */}
              {loadState === 'loading' && (
                <div className="absolute inset-0 z-10 flex items-center justify-center bg-surface-terminal">
                  <div className="text-center">
                    <div className="flex gap-[0.1875em] justify-center mb-[0.5em]">
                      <span className="inline-block w-[0.375em] h-[0.375em] rounded-full bg-accent-info/60 animate-bounce" style={{ animationDelay: '0ms' }} />
                      <span className="inline-block w-[0.375em] h-[0.375em] rounded-full bg-accent-info/60 animate-bounce" style={{ animationDelay: '150ms' }} />
                      <span className="inline-block w-[0.375em] h-[0.375em] rounded-full bg-accent-info/60 animate-bounce" style={{ animationDelay: '300ms' }} />
                    </div>
                    <span className="text-[0.6875em] text-theme-muted">Loading...</span>
                  </div>
                </div>
              )}

              <webview
                ref={webviewRef as any}
                src={browser.url}
                className="w-full h-full border-0 bg-white"
                style={{ display: 'inline-flex' }}
              />
            </>
          )}
        </div>
      )}

      {/* Resize grip — kept for drag resizing alongside viewport presets */}
      {!collapsed && <ResizeGrip onMouseDown={onResizeStart} />}
    </div>
  )
}
