import { useMemo } from 'react'
import { useOrbiterStore } from '../stores/orbiter-store'

export function CostDashboard({ onClose }: { onClose: () => void }) {
  const cards = useOrbiterStore((s) => s.cards)
  const projects = useOrbiterStore((s) => s.projects)
  const connections = useOrbiterStore((s) => s.connections)

  const stats = useMemo(() => {
    const allCards = Object.values(cards).filter((c) => !c.isTutorial)

    // Totals
    const totalCost = allCards.reduce((s, c) => s + c.costUsd, 0)
    const totalTokens = {
      input: allCards.reduce((s, c) => s + c.tokenUsage.input, 0),
      output: allCards.reduce((s, c) => s + c.tokenUsage.output, 0),
      cacheRead: allCards.reduce((s, c) => s + c.tokenUsage.cacheRead, 0),
      cacheWrite: allCards.reduce((s, c) => s + c.tokenUsage.cacheWrite, 0),
    }

    // By project
    const byProject: Record<string, { name: string; cost: number; cards: { label: string; cost: number }[] }> = {}
    for (const card of allCards) {
      const conn = connections.find((c) => c.target === card.id)
      const project = conn ? projects[conn.source] : null
      const projectId = project?.id || '__standalone__'
      const projectName = project?.name || 'Standalone'

      if (!byProject[projectId]) {
        byProject[projectId] = { name: projectName, cost: 0, cards: [] }
      }
      byProject[projectId].cost += card.costUsd
      byProject[projectId].cards.push({ label: card.label, cost: card.costUsd })
    }

    // By model
    const byModel: Record<string, number> = {}
    for (const card of allCards) {
      const model = card.model || 'unknown'
      byModel[model] = (byModel[model] || 0) + card.costUsd
    }

    return { totalCost, totalTokens, byProject, byModel }
  }, [cards, projects, connections])

  const formatCost = (n: number) => `$${n.toFixed(4)}`
  const formatTokens = (n: number) => n.toLocaleString()

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50" onClick={onClose}>
      <div
        className="w-[480px] max-h-[70vh] rounded-xl border border-border bg-surface-card shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold text-theme-primary">Cost Dashboard</h2>
          <button onClick={onClose} className="text-theme-muted hover:text-theme-tertiary transition p-1">
            <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {/* Session total */}
          <div className="text-center">
            <div className="text-3xl font-light text-theme-primary">{formatCost(stats.totalCost)}</div>
            <div className="text-[10px] text-theme-muted mt-1">This Session</div>
          </div>

          <div className="border-t border-border-subtle" />

          {/* By Project */}
          <div>
            <h3 className="text-[10px] text-theme-faint uppercase tracking-wider font-semibold mb-2">By Project</h3>
            {Object.entries(stats.byProject).map(([id, proj]) => (
              <div key={id} className="mb-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-theme-primary font-semibold">{proj.name}</span>
                  <span className="text-xs text-theme-secondary">{formatCost(proj.cost)}</span>
                </div>
                {proj.cards.map((card, i) => (
                  <div key={i} className="flex items-center justify-between pl-4 mt-0.5">
                    <span className="text-[10px] text-theme-muted">{card.label}</span>
                    <span className="text-[10px] text-theme-muted">{formatCost(card.cost)}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>

          <div className="border-t border-border-subtle" />

          {/* By Model */}
          <div>
            <h3 className="text-[10px] text-theme-faint uppercase tracking-wider font-semibold mb-2">By Model</h3>
            {Object.entries(stats.byModel)
              .sort(([, a], [, b]) => b - a)
              .map(([model, cost]) => {
                const pct = stats.totalCost > 0 ? Math.round((cost / stats.totalCost) * 100) : 0
                const shortName = model.replace('claude-', '').replace(/-\d+$/, '')
                return (
                  <div key={model} className="flex items-center gap-2 mb-1">
                    <span className="text-xs text-theme-primary flex-1">{shortName}</span>
                    <div className="w-[100px] h-1.5 rounded-full bg-border-subtle overflow-hidden">
                      <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="text-[10px] text-theme-muted w-[70px] text-right">
                      {formatCost(cost)} ({pct}%)
                    </span>
                  </div>
                )
              })}
          </div>

          <div className="border-t border-border-subtle" />

          {/* Token Usage */}
          <div>
            <h3 className="text-[10px] text-theme-faint uppercase tracking-wider font-semibold mb-2">Token Usage</h3>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded border border-border-subtle p-2.5 text-center">
                <div className="text-sm font-light text-theme-primary">{formatTokens(stats.totalTokens.input)}</div>
                <div className="text-[9px] text-theme-muted">Input</div>
              </div>
              <div className="rounded border border-border-subtle p-2.5 text-center">
                <div className="text-sm font-light text-theme-primary">{formatTokens(stats.totalTokens.output)}</div>
                <div className="text-[9px] text-theme-muted">Output</div>
              </div>
              <div className="rounded border border-border-subtle p-2.5 text-center">
                <div className="text-sm font-light text-theme-primary">{formatTokens(stats.totalTokens.cacheRead)}</div>
                <div className="text-[9px] text-theme-muted">Cache Read</div>
              </div>
              <div className="rounded border border-border-subtle p-2.5 text-center">
                <div className="text-sm font-light text-theme-primary">{formatTokens(stats.totalTokens.cacheWrite)}</div>
                <div className="text-[9px] text-theme-muted">Cache Write</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
