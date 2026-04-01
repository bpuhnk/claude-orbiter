import { useState } from 'react'
import { useOrbiterStore } from '../../stores/orbiter-store'

export function PinnedFiles({ cardId, pinnedFiles, projectPath }: {
  cardId: string
  pinnedFiles: string[]
  projectPath: string | null
}) {
  const [collapsed, setCollapsed] = useState(false)
  const unpinFile = useOrbiterStore((s) => s.unpinFile)

  if (pinnedFiles.length === 0) return null

  return (
    <div className="border-b border-border">
      <button
        onClick={() => setCollapsed(!collapsed)}
        className="flex items-center gap-1.5 w-full px-3 py-1.5 text-[10px] text-theme-muted hover:text-theme-tertiary transition"
      >
        <span>{collapsed ? '\u25B8' : '\u25BE'}</span>
        <span className="font-semibold">Pinned Files</span>
        <span className="text-theme-faint">({pinnedFiles.length}/10)</span>
      </button>

      {!collapsed && (
        <div className="px-3 pb-2 space-y-0.5">
          {pinnedFiles.map((filePath) => {
            const displayName = projectPath
              ? filePath.replace(projectPath + '/', '')
              : filePath.split('/').pop() || filePath

            return (
              <div key={filePath} className="flex items-center gap-1.5 group">
                <span className="text-[10px] text-theme-faint">\uD83D\uDCCC</span>
                <button
                  onClick={() => {
                    // Open in editor
                    const state = useOrbiterStore.getState()
                    const conn = state.connections.find((c) => c.target === cardId)
                    if (conn) {
                      state.openFileInEditor(conn.source, filePath)
                    }
                  }}
                  className="text-[10px] text-theme-secondary hover:text-accent transition truncate flex-1 text-left font-mono"
                  title={filePath}
                >
                  {displayName}
                </button>
                <button
                  onClick={() => unpinFile(cardId, filePath)}
                  className="text-theme-faint hover:text-status-error transition text-[9px] opacity-0 group-hover:opacity-100"
                  title="Unpin"
                >
                  &#10005;
                </button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
