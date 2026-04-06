import { useMemo } from 'react'
import { useOrbiterStore } from '../../stores/orbiter-store'

export function StatusBar() {
  const cards = useOrbiterStore((s) => s.cards)

  const { count, running, totalCost } = useMemo(() => {
    const list = Object.values(cards)
    return {
      count: list.length,
      running: list.filter((c) => c.status === 'running').length,
      totalCost: list.reduce((sum, c) => sum + c.costUsd, 0)
    }
  }, [cards])

  return (
    <footer data-tour="status-bar" className="flex items-center justify-between border-t border-border bg-surface-card px-4 py-1.5 text-[11px] text-theme-muted">
      <div className="flex gap-4">
        <span>{count} instance{count !== 1 ? 's' : ''}</span>
        <span>{running} running</span>
      </div>
      <div>
        Total: ${totalCost.toFixed(4)}
      </div>
    </footer>
  )
}
