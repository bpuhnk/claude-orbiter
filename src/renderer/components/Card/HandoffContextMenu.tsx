import { useState, useRef, useEffect, useMemo } from 'react'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { usePipelineStore } from '../../stores/pipeline-store'

interface HandoffContextMenuProps {
  sourceCardId: string
  message: string
  position: { x: number; y: number }
  onClose: () => void
}

export function HandoffContextMenu({ sourceCardId, message, position, onClose }: HandoffContextMenuProps) {
  const cards = useOrbiterStore((s) => s.cards)
  const allConnections = usePipelineStore((s) => s.connections)
  const connections = useMemo(
    () => allConnections.filter((c) => c.sourceCardId === sourceCardId),
    [allConnections, sourceCardId]
  )
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onClose()
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [onClose])

  const otherCards = Object.values(cards).filter(
    (c) => c.id !== sourceCardId && !c.parentCardId
  )

  // Connected cards first
  const connectedIds = new Set(connections.map((c) => c.targetCardId))
  const sorted = [
    ...otherCards.filter((c) => connectedIds.has(c.id)),
    ...otherCards.filter((c) => !connectedIds.has(c.id)),
  ]

  const handleSend = (targetCardId: string) => {
    const result = usePipelineStore.getState().manualHandoff(
      sourceCardId, targetCardId, message,
      useOrbiterStore.getState().cards
    )
    if (result) {
      const store = useOrbiterStore.getState()
      store.addUserMessage(result.targetCardId, result.message)
      store.sendCardMessage(result.targetCardId, result.message)
    }
    onClose()
  }

  return (
    <div
      ref={menuRef}
      className="fixed z-[90] rounded-lg border border-border bg-surface-elevated shadow-xl overflow-hidden"
      style={{ left: position.x, top: position.y }}
    >
      <div className="px-3 py-1.5 text-[10px] text-theme-muted border-b border-border-subtle">
        Send to...
      </div>
      <div className="max-h-[200px] overflow-y-auto">
        {sorted.map((card) => (
          <button
            key={card.id}
            onClick={() => handleSend(card.id)}
            className="w-full px-3 py-1.5 text-left text-xs text-theme-secondary hover:bg-border transition flex items-center gap-2"
          >
            <span className="text-[10px]">{card.icon || '\u25cf'}</span>
            <span className="truncate">{card.label}</span>
            {connectedIds.has(card.id) && (
              <span className="ml-auto text-[8px] text-accent">connected</span>
            )}
          </button>
        ))}
        {sorted.length === 0 && (
          <div className="px-3 py-2 text-[10px] text-theme-muted">No other cards on canvas</div>
        )}
      </div>
      <button
        onClick={() => {
          // Find the source card's project to pass context
          const state = useOrbiterStore.getState()
          const conn = state.connections.find((c) => c.target === sourceCardId)
          const projectId = conn?.source && state.projects[conn.source] ? conn.source : undefined
          window.dispatchEvent(new CustomEvent('orbiter:open-agent-picker', { detail: { projectId, handoffMessage: message } }))
          onClose()
        }}
        className="w-full px-3 py-1.5 text-left text-xs text-accent hover:bg-border transition border-t border-border-subtle"
      >
        + New card from template...
      </button>
    </div>
  )
}
