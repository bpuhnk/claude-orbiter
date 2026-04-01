import { useOrbiterStore } from '../../stores/orbiter-store'

const STEP = 0.1

export function FontScaleControl({ nodeId }: { nodeId: string }) {
  const scale = useOrbiterStore((s) => s.fontScales[nodeId] ?? s.globalFontScale)
  const setNodeFontScale = useOrbiterStore((s) => s.setNodeFontScale)

  const decrease = (e: React.MouseEvent) => {
    e.stopPropagation()
    setNodeFontScale(nodeId, Math.round((scale - STEP) * 10) / 10)
  }

  const increase = (e: React.MouseEvent) => {
    e.stopPropagation()
    setNodeFontScale(nodeId, Math.round((scale + STEP) * 10) / 10)
  }

  const reset = (e: React.MouseEvent) => {
    e.stopPropagation()
    setNodeFontScale(nodeId, null) // reset to global
  }

  const isDefault = useOrbiterStore((s) => !(nodeId in s.fontScales))

  return (
    <div className="flex items-center gap-0.5 nodrag">
      <button
        onClick={decrease}
        className="rounded px-1 py-0.5 text-[9px] text-theme-muted hover:text-theme-tertiary hover:bg-border transition leading-none"
        title="Decrease font size"
      >
        A-
      </button>
      <button
        onClick={reset}
        className={`rounded px-1 py-0.5 text-[9px] transition leading-none ${
          isDefault ? 'text-theme-faint' : 'text-accent-muted hover:text-accent hover:bg-accent/10'
        }`}
        title={isDefault ? `${Math.round(scale * 100)}%` : `${Math.round(scale * 100)}% (click to reset)`}
      >
        {Math.round(scale * 100)}%
      </button>
      <button
        onClick={increase}
        className="rounded px-1 py-0.5 text-[9px] text-theme-muted hover:text-theme-tertiary hover:bg-border transition leading-none"
        title="Increase font size"
      >
        A+
      </button>
    </div>
  )
}

/** Hook to get the effective zoom value for a node */
export function useNodeZoom(nodeId: string): number {
  return useOrbiterStore((s) => s.fontScales[nodeId] ?? s.globalFontScale)
}
